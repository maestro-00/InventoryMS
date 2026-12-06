import { createFileRoute } from "@tanstack/react-router";
import { PaymentMethodForm } from "../../../../features/billing/payment-method/payment-method-form";
import { RecoveryPanel } from "../../../../features/billing/invoices/invoice-history";

export const Route = createFileRoute("/_authenticated/settings/billing/methods")({
  component: BillingMethodsPage,
});

function BillingMethodsPage() {
  return (
    <section className="flex flex-col gap-6">
      <PaymentMethodForm />
      <RecoveryPanel />
    </section>
  );
}
