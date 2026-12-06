import { createFileRoute, Link } from "@tanstack/react-router";
import { PaymentReturnStatus } from "../billing";
import { useBillingSubscription } from "../../../../features/billing/api/billing-queries";
import { PageHeader } from "../../../../shared/ui/patterns/page-header";
import { TaskCard } from "../../../../shared/ui/patterns/task-card";

export const Route = createFileRoute("/_authenticated/settings/billing/")({
  component: BillingOverviewPage,
});

function BillingOverviewPage() {
  const subscription = useBillingSubscription();
  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Subscription overview"
        description="See your current plan, renewal timing and the next billing task."
      />
      <PaymentReturnStatus />
      {subscription.isPending ? (
        <p role="status">Loading subscription summary…</p>
      ) : null}
      {subscription.data ? (
        <section
          aria-label="Current subscription"
          className="rounded-xl border bg-card p-4"
        >
          <h2 className="font-semibold">
            {subscription.data.plan} · {subscription.data.billingCycle}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Status: {subscription.data.status}
          </p>
          {subscription.data.nextRenewalAt ? (
            <p className="mt-1 text-sm">
              Next renewal:{" "}
              {new Date(subscription.data.nextRenewalAt).toLocaleDateString("en-GB")}
            </p>
          ) : null}
        </section>
      ) : null}
      {subscription.isError ? (
        <div role="alert" className="rounded-lg border p-4">
          Subscription details could not be loaded. Refresh the page or try again
          shortly.
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <TaskCard
          to="/settings/billing/plans"
          title="Plans"
          description="Compare published plan limits and review one supported change."
          action="Review plans"
        />
        <TaskCard
          to="/settings/billing/methods"
          title="Payment methods"
          description="Review the current method and recover a pending payment."
          action="Manage methods"
        />
        <TaskCard
          to="/settings/billing/invoices"
          title="Invoices"
          description="Review recent billing documents."
          action="Open invoices"
        />
        <TaskCard
          to="/settings/billing/details"
          title="Business data and cancellation"
          description="Export business data or review cancellation consequences."
          action="Review account actions"
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Questions about billing?{" "}
        <Link to="/settings/billing/details" className="underline">
          Review business data and cancellation options
        </Link>
        .
      </p>
    </section>
  );
}
