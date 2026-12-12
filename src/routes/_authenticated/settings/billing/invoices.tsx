import { createFileRoute } from "@tanstack/react-router";
import { InvoiceHistory } from "../../../../features/billing/invoices/invoice-history";

export const Route = createFileRoute("/_authenticated/settings/billing/invoices")({
  component: BillingInvoicesPage,
});

function BillingInvoicesPage() {
  return <InvoiceHistory />;
}
