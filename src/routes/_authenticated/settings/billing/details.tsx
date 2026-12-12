import { createFileRoute } from "@tanstack/react-router";
import { CancellationPanel } from "../../../../features/billing/subscription/cancellation";
import { DataExportPanel } from "../../../../features/billing/invoices/invoice-history";
import { PageHeader } from "../../../../shared/ui/patterns/page-header";

export const Route = createFileRoute("/_authenticated/settings/billing/details")({
  component: BillingAccountDetailsPage,
});

function BillingAccountDetailsPage() {
  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title="Business data and cancellation"
        description="These actions affect access or create a business data export. Review the consequences before continuing."
      />
      <DataExportPanel />
      <CancellationPanel />
    </section>
  );
}
