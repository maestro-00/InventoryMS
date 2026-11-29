import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createPaymentIntent,
  scheduleSubscriptionChange,
  usePaymentIntentStatus,
  type BillingQuote,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { Checkbox } from "../../../shared/ui/checkbox";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { formatUtcDateTime } from "../../../shared/utils/date-time";

export function ChangeQuote({
  quote,
  purpose,
}: {
  quote: BillingQuote;
  purpose: string;
}) {
  const acknowledgementId = useId();
  const [acknowledged, setAcknowledged] = useState(false);
  const key = useRef(crypto.randomUUID());
  const client = useQueryClient();
  const schedule = useMutation({
    mutationFn: scheduleSubscriptionChange,
    onSuccess: (data) =>
      client.setQueriesData(
        {
          predicate: (q) => q.queryKey[4] === "billing-subscription",
        },
        data,
      ),
  });
  const payment = useMutation({
    mutationFn: () =>
      createPaymentIntent({ quoteId: quote.quoteId, methodKind: "card" }, key.current),
  });
  const status = usePaymentIntentStatus(payment.data?.intentId ?? null);
  useEffect(() => {
    if (status.data?.status === "succeeded")
      void client.invalidateQueries({
        predicate: (q) => q.queryKey[4] === "billing-subscription",
      });
  }, [client, status.data?.status]);
  const problem = toProblem(schedule.error ?? payment.error ?? status.error);
  const upgrade = purpose === "Upgrade";
  return (
    <section aria-label="Change quote" className="flex flex-col gap-3">
      <p>
        Effective {formatUtcDateTime(quote.effectiveAt)}; next charge{" "}
        {quote.nextRenewalTotal} {quote.currency} on{" "}
        {formatUtcDateTime(quote.nextRenewalAt)}.
      </p>
      {upgrade && quote.upgradeEndsAt ? (
        <p>
          Upgrade applies until {formatUtcDateTime(quote.upgradeEndsAt)}.
          {quote.prepaidRenewalPlan && quote.prepaidRenewalCycle
            ? ` Your paid ${quote.prepaidRenewalPlan} (${quote.prepaidRenewalCycle}) period starts then.`
            : null}
        </p>
      ) : null}
      <p>
        Charge: {quote.totalAmount} {quote.currency}; tax: {quote.taxAmount}; proration
        credit: {quote.prorationCredit}.
      </p>
      {quote.exceededLimits.length > 0 ? (
        <p>
          Limits exceeded: {quote.exceededLimits.join(", ")}. Existing data stays
          viewable and exportable.
        </p>
      ) : null}
      {quote.requiresAcknowledgement ? (
        <label htmlFor={acknowledgementId} className="flex items-center gap-2">
          <Checkbox
            id={acknowledgementId}
            checked={acknowledged}
            onCheckedChange={(value) => {
              setAcknowledged(value === true);
            }}
            aria-label="Acknowledge exceeded limits"
          />
          I acknowledge the exceeded limits.
        </label>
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
      <Button
        type="button"
        disabled={
          (quote.requiresAcknowledgement && !acknowledged) ||
          schedule.isPending ||
          payment.isPending ||
          schedule.isSuccess ||
          Boolean(payment.data)
        }
        onClick={() => {
          if (upgrade) payment.mutate();
          else
            schedule.mutate({
              quoteId: quote.quoteId,
              acknowledgeExceededLimits: acknowledged,
            });
        }}
      >
        {payment.isPending || schedule.isPending ? "Confirming…" : "Confirm change"}
      </Button>
    </section>
  );
}
