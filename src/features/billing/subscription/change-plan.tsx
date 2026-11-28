import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  createSubscriptionQuote,
  useBillingSubscription,
  useBillingPlans,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { SelectField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { ChangeQuote } from "./change-quote";
import {
  buildPlanFeatureBullets,
  isContactSalesPlan,
} from "../plans/plan-presentation";
import { formatGhanaMoney } from "../../../shared/money/decimal";

export function ChangePlanForm() {
  const [planId, setPlanId] = useState("");
  const [cycle, setCycle] = useState("");
  const [purpose, setPurpose] = useState("Downgrade");
  const subscription = useBillingSubscription();
  const plans = useBillingPlans();
  const selectedCycle = cycle || subscription.data?.billingCycle || "Monthly";
  const choices = (plans.data ?? []).filter((plan) => !isContactSalesPlan(plan));
  const selected = choices.find((plan) => plan.id === planId);
  const current = plans.data?.find(
    (plan) =>
      plan.name === subscription.data?.plan || plan.tier === subscription.data?.plan,
  );
  const added =
    selected && current
      ? Object.fromEntries(
          Object.entries(selected.features ?? {}).filter(
            ([feature, enabled]) => enabled && !current.features?.[feature],
          ),
        )
      : {};
  const addedFeatures =
    selected && Object.keys(added).length > 0
      ? buildPlanFeatureBullets({
          id: selected.id,
          name: selected.name,
          tier: selected.tier,
          features: added,
        })
      : [];
  const price =
    selectedCycle === "Annual" ? selected?.annualPrice : selected?.monthlyPrice;
  const quote = useMutation({ mutationFn: createSubscriptionQuote });
  const problem = toProblem(subscription.error ?? plans.error ?? quote.error);
  function preview(next: string) {
    setPurpose(next);
    quote.mutate({ targetPlanId: planId, billingCycle: selectedCycle, purpose: next });
  }
  if (plans.isPending || subscription.isPending)
    return (
      <section aria-label="Change plan">
        <h2>Change plan</h2>
        <p role="status">Loading current billing and published plans…</p>
      </section>
    );
  return (
    <section aria-label="Change plan" className="flex flex-col gap-3">
      <h2>Change plan</h2>
      <p>
        Preview price and timing before confirming. Upgrades require confirmed payment;
        downgrades and cycle changes begin at period end.
      </p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      <SelectField
        label="Target plan"
        value={planId}
        disabled={quote.isPending}
        options={[
          { value: "", label: "Choose a plan" },
          ...choices.map((plan) => ({ value: plan.id, label: plan.name })),
        ]}
        onChange={(event) => {
          setPlanId(event.target.value);
          quote.reset();
        }}
      />
      {selected ? (
        <section aria-label="Selected plan terms" className="flex flex-col gap-2">
          <h3>{selected.name}</h3>
          <p>
            {price == null
              ? "Request a quote for the exact price."
              : formatGhanaMoney(String(price), selected.currency ?? "GHS")}{" "}
            · {selectedCycle}
          </p>
          <ul>
            {buildPlanFeatureBullets(selected).map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
          {addedFeatures.length > 0 ? (
            <section aria-label="Added features">
              <h4>Added features</h4>
              <ul>
                {addedFeatures.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <p>Review tax, proration, and timing in the confirmation quote.</p>
        </section>
      ) : null}
      <label className="flex items-center gap-2">
        Billing cycle
        <select
          aria-label="Billing cycle"
          value={selectedCycle}
          disabled={quote.isPending}
          onChange={(event) => {
            setCycle(event.target.value);
            quote.reset();
          }}
        >
          <option>Monthly</option>
          <option>Annual</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!selected || quote.isPending}
          onClick={() => {
            preview("Upgrade");
          }}
        >
          Preview upgrade
        </Button>
        <Button
          disabled={!selected || quote.isPending}
          onClick={() => {
            preview("Downgrade");
          }}
        >
          Preview scheduled change
        </Button>
        <Button
          disabled={!selected || quote.isPending}
          onClick={() => {
            preview("CycleSwitch");
          }}
        >
          Preview cycle switch
        </Button>
      </div>
      {quote.isPending ? <p role="status">Loading quote…</p> : null}
      {quote.data ? (
        <ChangeQuote key={quote.data.quoteId} quote={quote.data} purpose={purpose} />
      ) : null}
    </section>
  );
}
