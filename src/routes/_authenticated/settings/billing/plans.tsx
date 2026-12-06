import { createFileRoute } from "@tanstack/react-router";
import { PlanComparison } from "../../../../features/billing/plans/plan-comparison";
import { ChangePlanForm } from "../../../../features/billing/subscription/change-plan";
import { parseAccountEntryIntent } from "../../../../shared/auth/redirect-target";

export const Route = createFileRoute("/_authenticated/settings/billing/plans")({
  validateSearch: (search: Record<string, unknown>) => parseAccountEntryIntent(search),
  component: BillingPlansPage,
});

function BillingPlansPage() {
  const intent = Route.useSearch();
  return (
    <section className="flex flex-col gap-6">
      <PlanComparison />
      <ChangePlanForm
        {...(intent.plan ? { initialPlanId: intent.plan } : {})}
        initialBillingCycle={intent.cycle === "annual" ? "Annual" : "Monthly"}
      />
    </section>
  );
}
