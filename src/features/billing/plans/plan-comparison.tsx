import { Check } from "lucide-react";
import { useBillingPlans, useBillingSubscription } from "../api/billing-queries";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { UsageMeter } from "../../marketing/plans/usage-meter";
import { cn } from "@/shared/utils/cn";
import { formatUtcDateTime } from "../../../shared/utils/date-time";
import { PlanComparisonTable } from "./plan-comparison-table";
import {
  buildPlanFeatureBullets,
  formatPlanPrice,
  isContactSalesPlan,
  salesContactHref,
  sortPlansByRank,
} from "./plan-presentation";

const usageLabels: Record<string, string> = {
  salesThisMonth: "Sales this month",
  locations: "Locations",
  users: "Staff users",
  products: "Products",
  registers: "Registers",
};

export function PlanComparison() {
  const plans = useBillingPlans();
  const subscription = useBillingSubscription();
  const problem = toProblem(plans.error ?? subscription.error);
  const currentPlanName = subscription.data?.plan ?? "";
  const planList = sortPlansByRank(plans.data ?? []);
  const currentPlan = planList.find((plan) =>
    [plan.name, plan.tier, plan.id].includes(currentPlanName),
  );
  const contactPlan = planList.find(isContactSalesPlan);

  return (
    <section aria-label="Plans" className="space-y-6 sm:space-y-8">
      <header>
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Compare plans</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Compare published monthly and annual prices, limits, and included features
          before reviewing a change.
        </p>
      </header>
      {subscription.data?.status === "PastDue" ||
      subscription.data?.status === "ReadOnly" ? (
        <p
          role="status"
          className="rounded-lg border border-amber-700 bg-amber-50 p-3 text-sm"
        >
          Recover billing before changing plans.{" "}
          <a className="underline" href="#billing-recovery">
            Go to billing recovery
          </a>
          .
        </p>
      ) : null}
      {subscription.isPending || plans.isPending ? (
        <p role="status">Loading current subscription and published plans…</p>
      ) : null}
      {subscription.data ? (
        <section
          aria-label="Current plan"
          className="rounded-lg bg-navy p-5 sm:p-6 md:p-7"
        >
          <p className="text-xs font-bold uppercase tracking-widest text-sky-300">
            Current plan
          </p>
          <div className="mt-1 flex flex-wrap items-end gap-2">
            <span className="text-2xl font-bold text-navy-foreground">
              {subscription.data.plan}
            </span>
            <span className="text-sm text-navy-foreground/70">
              · {subscription.data.status}
            </span>
          </div>
          <p className="mt-1 text-xs text-navy-foreground/70">
            Billing cycle: {subscription.data.billingCycle}
          </p>
          {subscription.data.trialEndsAt ? (
            <p className="mt-1 text-xs text-navy-foreground/70">
              Trial ends {formatUtcDateTime(subscription.data.trialEndsAt)}
            </p>
          ) : (
            <p className="mt-1 text-xs text-navy-foreground/70">
              Period ends {formatUtcDateTime(subscription.data.currentPeriodEnd)}
            </p>
          )}
        </section>
      ) : null}
      {subscription.data?.usage.length ? (
        <section className="rounded-lg border border-border bg-card p-4 sm:p-6">
          <h2 className="mb-5 text-base font-semibold text-foreground">Plan usage</h2>
          <div className="flex flex-col gap-6 md:flex-row md:gap-8">
            {subscription.data.usage.map((row) => (
              <UsageMeter
                key={row.metric}
                label={usageLabels[row.metric] ?? row.metric}
                used={row.used}
                unlimited={row.limit == null}
                {...(row.limit != null ? { total: row.limit } : {})}
              />
            ))}
          </div>
        </section>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {planList.length ? (
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
          {planList.map((plan) => {
            const isCurrent = currentPlan?.id === plan.id;
            const contactSales = isContactSalesPlan(plan);
            return (
              <article
                key={plan.id}
                aria-label={`Plan ${plan.name}`}
                aria-current={isCurrent ? "true" : undefined}
                className={cn(
                  "flex flex-col rounded-lg border p-5 sm:p-6",
                  isCurrent
                    ? "border-primary bg-card text-card-foreground ring-1 ring-primary/20"
                    : "border-border bg-card text-card-foreground",
                )}
              >
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2
                    className={cn(
                      "text-base font-semibold",
                      isCurrent ? "text-card-foreground" : "text-foreground",
                    )}
                  >
                    {plan.name}
                  </h2>
                  {isCurrent ? (
                    <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                      Current
                    </span>
                  ) : null}
                </div>
                {contactSales ? (
                  <p className="mb-4 text-2xl font-bold">Custom pricing</p>
                ) : (
                  <dl className="mb-5 grid grid-cols-2 gap-3 rounded-md border p-3 text-sm">
                    <div>
                      <dt className="text-muted-foreground">Monthly</dt>
                      <dd className="font-semibold">
                        {formatPlanPrice(plan, "monthly")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Annual</dt>
                      <dd className="font-semibold">
                        {formatPlanPrice(plan, "annual")}
                      </dd>
                    </div>
                    {plan.annualSavings && plan.annualSavings > 0 ? (
                      <div className="col-span-2 text-xs text-success">
                        Save GHS {plan.annualSavings.toLocaleString("en-GH")} per year
                        with annual billing.
                      </div>
                    ) : null}
                  </dl>
                )}
                <ul className="mb-5 flex flex-1 flex-col gap-2.5">
                  {buildPlanFeatureBullets(plan).map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 size-[13px] shrink-0 text-success"
                        aria-hidden
                      />
                      <span className="text-sm">{feature}</span>
                    </li>
                  ))}
                </ul>
                {isCurrent ? (
                  <p className="rounded-md border border-primary py-2.5 text-center text-sm font-medium">
                    Current plan
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}
      {contactPlan ? (
        <p className="text-sm text-muted-foreground">
          Need a tailored plan?{" "}
          <a href={salesContactHref()} className="font-medium text-primary underline">
            Contact sales about {contactPlan.name}
          </a>
          .
        </p>
      ) : null}
      {planList.length > 0 ? (
        <section aria-labelledby="plan-feature-comparison">
          <h2
            id="plan-feature-comparison"
            className="mb-5 text-base font-semibold text-foreground"
          >
            Compare features and limits
          </h2>
          <PlanComparisonTable
            plans={planList}
            {...(currentPlan ? { currentPlanId: currentPlan.id } : {})}
          />
        </section>
      ) : null}
    </section>
  );
}
