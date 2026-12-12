import { useRef, useState } from "react";
import {
  useBillingPlans,
  useBillingSubscription,
  usePlanChangePreview,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { SelectField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { ChangeQuote } from "./change-quote";
import {
  isContactSalesPlan,
  salesContactHref,
  sortPlansByRank,
} from "../plans/plan-presentation";

type Selection = { targetPlanId: string; billingCycle: "Monthly" | "Annual" };

export function ChangePlanForm({
  initialPlanId = "",
  initialBillingCycle = "Monthly",
}: {
  initialPlanId?: string;
  initialBillingCycle?: "Monthly" | "Annual";
} = {}) {
  const [selection, setSelection] = useState<Selection>(() => ({
    targetPlanId: initialPlanId,
    billingCycle: initialBillingCycle,
  }));
  const idempotencyRef = useRef<{ selection: Selection; key: string } | null>(null);
  const subscription = useBillingSubscription();
  const plans = useBillingPlans();
  const review = usePlanChangePreview();
  const choices = sortPlansByRank(plans.data ?? []);
  const current = choices.find((plan) =>
    [plan.name, plan.tier, plan.id].includes(subscription.data?.plan ?? ""),
  );
  const problem = toProblem(subscription.error ?? plans.error ?? review.error);

  function updateSelection(next: Selection) {
    setSelection(next);
    idempotencyRef.current = null;
    review.reset();
  }

  function submitReview() {
    if (!selection.targetPlanId) return;
    if (
      !idempotencyRef.current ||
      idempotencyRef.current.selection.targetPlanId !== selection.targetPlanId ||
      idempotencyRef.current.selection.billingCycle !== selection.billingCycle
    ) {
      idempotencyRef.current = {
        selection: { ...selection },
        key: crypto.randomUUID(),
      };
    }
    review.mutate({ input: selection, idempotencyKey: idempotencyRef.current.key });
  }

  if (plans.isPending || subscription.isPending) {
    return (
      <section aria-label="Change plan">
        <h2>Review a plan change</h2>
        <p role="status">Loading current billing and published plans…</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Change plan"
      className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5"
    >
      <div>
        <h2 className="text-lg font-semibold">Review a plan change</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a published plan and billing cycle. The server will show whether the
          selection can be paid, scheduled, or needs a different action.
        </p>
      </div>
      {current ? (
        <p className="text-sm">
          Current plan: <strong>{current.name}</strong> ·{" "}
          {subscription.data?.billingCycle}
        </p>
      ) : null}
      {subscription.data &&
      ["PastDue", "ReadOnly"].includes(subscription.data.status) ? (
        <p role="status" className="rounded-md bg-amber-50 p-3 text-sm">
          Recover billing before changing plans.{" "}
          <a href="#billing-recovery" className="underline">
            Go to billing recovery
          </a>
          .
        </p>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Target plan"
          value={selection.targetPlanId}
          disabled={review.isPending}
          options={[
            { value: "", label: "Choose a plan" },
            ...choices.map((plan) => ({
              value: plan.id,
              label: isContactSalesPlan(plan)
                ? `${plan.name} · contact sales`
                : plan.name,
            })),
          ]}
          onChange={(event) => {
            updateSelection({ ...selection, targetPlanId: event.target.value });
          }}
        />
        <label className="flex flex-col gap-2 text-sm font-medium">
          Billing cycle
          <select
            aria-label="Billing cycle"
            className="min-h-touch rounded-md border bg-background px-3 py-2"
            value={selection.billingCycle}
            disabled={review.isPending}
            onChange={(event) => {
              updateSelection({
                ...selection,
                billingCycle: event.target.value === "Annual" ? "Annual" : "Monthly",
              });
            }}
          >
            <option value="Monthly">Monthly</option>
            <option value="Annual">Annual</option>
          </select>
        </label>
      </div>
      <Button
        type="button"
        className="self-start"
        disabled={!selection.targetPlanId || review.isPending}
        onClick={submitReview}
      >
        {review.isPending ? "Reviewing…" : "Review plan change"}
      </Button>
      {review.data?.selectionStatus === "contact_sales" ? (
        <p role="status">
          {review.data.contactAction ?? "Contact sales to review a suitable plan."}{" "}
          <a className="font-medium text-primary underline" href={salesContactHref()}>
            Contact sales
          </a>
          .
        </p>
      ) : null}
      {review.data?.selectionStatus === "blocked" ? (
        <section
          role="alert"
          aria-label="Plan change unavailable"
          className="rounded-lg border border-amber-700 bg-amber-50 p-4"
        >
          <h3 className="font-semibold">This selection is unavailable</h3>
          <p className="mt-1 text-sm">
            {review.data.reasonCode === "combined_upgrade_cycle_unsupported"
              ? "An upgrade and billing-cycle change cannot be combined. Review an upgrade using your current cycle, then review the cycle change separately."
              : "Refresh billing and choose a currently supported plan change."}
          </p>
          {review.data.alternatives?.length ? (
            <ul className="mt-2 list-disc pl-5 text-sm">
              {review.data.alternatives.map((alternative) => (
                <li key={alternative}>{alternative}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {review.data?.selectionStatus === "no_change" ? (
        <p role="status">
          You already have this plan and billing cycle. No quote or payment is needed.
        </p>
      ) : null}
      {review.data?.selectionStatus === "reviewable" ? (
        <ChangeQuote
          key={`${review.data.quoteId ?? "none"}-${review.data.expiresAt ?? "none"}`}
          preview={review.data}
          onBack={() => {
            review.reset();
          }}
        />
      ) : null}
    </section>
  );
}
