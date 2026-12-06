import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createPaymentIntent,
  scheduleSubscriptionChange,
  usePaymentIntentStatus,
  type BillingPlanChangePreview,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { Checkbox } from "../../../shared/ui/checkbox";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { formatUtcDateTime } from "../../../shared/utils/date-time";

function amount(value: number | null, currency: string): string {
  return value === null ? "Unavailable" : `${String(value)} ${currency}`;
}

function expiryStore(deadline: number) {
  return {
    getSnapshot: () => !Number.isFinite(deadline) || Date.now() >= deadline,
    subscribe: (notify: () => void) => {
      if (!Number.isFinite(deadline)) return () => undefined;
      let timer: ReturnType<typeof setTimeout>;
      function schedule() {
        const remaining = deadline - Date.now();
        // Browser timer delays are signed 32-bit integers; distant deadlines
        // must wake and reschedule rather than overflowing to an immediate loop.
        timer = setTimeout(
          () => {
            notify();
            if (Date.now() < deadline) schedule();
          },
          Math.max(0, Math.min(remaining, 2_147_483_647)),
        );
      }
      schedule();
      document.addEventListener("visibilitychange", notify);
      return () => {
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", notify);
      };
    },
  };
}

export function ChangeQuote({
  preview,
  onBack,
}: {
  preview: BillingPlanChangePreview;
  onBack: () => void;
}) {
  const acknowledgementId = useId();
  const [acknowledged, setAcknowledged] = useState(false);
  const key = useRef(crypto.randomUUID());
  const client = useQueryClient();
  const schedule = useMutation({
    mutationFn: scheduleSubscriptionChange,
    onSuccess: () =>
      client.invalidateQueries({
        predicate: (q) => q.queryKey[4] === "billing-subscription",
      }),
  });
  const payment = useMutation({
    mutationFn: () =>
      preview.quoteId
        ? createPaymentIntent(
            { quoteId: preview.quoteId, methodKind: "card" },
            key.current,
          )
        : Promise.reject(new Error("This review has no payable quote.")),
  });
  const status = usePaymentIntentStatus(payment.data?.intentId ?? null);
  useEffect(() => {
    if (status.data?.status === "succeeded")
      void client.invalidateQueries({
        predicate: (q) => q.queryKey[4] === "billing-subscription",
      });
  }, [client, status.data?.status]);

  const problem = toProblem(schedule.error ?? payment.error ?? status.error);
  const expiresAt = preview.expiresAt ? Date.parse(preview.expiresAt) : Number.NaN;
  const expiry = useMemo(() => expiryStore(expiresAt), [expiresAt]);
  const expired = useSyncExternalStore(
    expiry.subscribe,
    expiry.getSnapshot,
    () => true,
  );
  const canCommit =
    Boolean(preview.quoteId) &&
    !expired &&
    (preview.commitAction === "pay" || preview.commitAction === "schedule");
  const currency = preview.targetTerms.currency;
  const pay = preview.commitAction === "pay";

  return (
    <section
      aria-label="Plan change review"
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <h3 className="font-semibold">Review your plan change</h3>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Current plan</dt>
          <dd>
            {preview.currentTerms.planName} · {preview.currentTerms.billingCycle}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">New plan</dt>
          <dd>
            {preview.targetTerms.planName} · {preview.targetTerms.billingCycle} ·
            published price {amount(preview.targetTerms.publishedAmount, currency)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Current published price</dt>
          <dd>
            {amount(
              preview.currentTerms.publishedAmount,
              preview.currentTerms.currency,
            )}{" "}
            · {preview.currentTerms.billingCycle}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Before tax and credit</dt>
          <dd>{amount(preview.baseAmount, currency)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Due now, including tax</dt>
          <dd>{amount(preview.totalAmount, currency)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tax</dt>
          <dd>{amount(preview.taxAmount, currency)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Proration credit</dt>
          <dd>{amount(preview.prorationCredit, currency)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Next renewal</dt>
          <dd>
            {amount(preview.nextRenewalTotal, currency)}
            {preview.nextRenewalAt
              ? ` on ${formatUtcDateTime(preview.nextRenewalAt)}`
              : ""}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Effective</dt>
          <dd>
            {preview.effectiveAt
              ? formatUtcDateTime(preview.effectiveAt)
              : "Unavailable"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Review expires</dt>
          <dd>
            {preview.expiresAt ? formatUtcDateTime(preview.expiresAt) : "Unavailable"}
          </dd>
        </div>
      </dl>
      {preview.exceededLimits?.length ? (
        <div className="rounded-md bg-amber-50 p-3 text-sm">
          <p>
            These limits will be exceeded: {preview.exceededLimits.join(", ")}. Existing
            data stays viewable and exportable.
          </p>
          {preview.requiresAcknowledgement ? (
            <label htmlFor={acknowledgementId} className="mt-2 flex items-center gap-2">
              <Checkbox
                id={acknowledgementId}
                checked={acknowledged}
                onCheckedChange={(value) => {
                  setAcknowledged(value === true);
                }}
              />
              I acknowledge the exceeded limits.
            </label>
          ) : null}
        </div>
      ) : null}
      {!canCommit ? (
        <p role="alert">
          {expired
            ? "This review expired or has no expiry. Review the change again for current terms."
            : "This review has no supported payment or scheduling action. Review the change again."}
        </p>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {payment.data ? (
        <p role="status">
          Payment {status.data?.status ?? payment.data.status}.{" "}
          {payment.data.approvalMessage} The plan changes only after confirmed payment.
        </p>
      ) : null}
      {schedule.isSuccess ? (
        <p role="status">Change scheduled for the paid period end.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          type="button"
          disabled={
            !canCommit ||
            (preview.requiresAcknowledgement === true && !acknowledged) ||
            schedule.isPending ||
            payment.isPending ||
            schedule.isSuccess ||
            Boolean(payment.data)
          }
          onClick={() => {
            if (!preview.quoteId) return;
            if (pay) payment.mutate();
            else if (preview.commitAction === "schedule")
              schedule.mutate({
                quoteId: preview.quoteId,
                acknowledgeExceededLimits: acknowledged,
              });
          }}
        >
          {payment.isPending || schedule.isPending
            ? "Confirming…"
            : pay
              ? "Pay now"
              : "Schedule change"}
        </Button>
      </div>
    </section>
  );
}
