import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchSupplierInvoiceDetail } from "../../../../features/purchasing/api/purchasing-api";
import { SupplierInvoiceDetail } from "../../../../features/purchasing/invoices/supplier-invoice-detail";
import { LoadingState } from "../../../../shared/ui/states/ui-state";
import { ProblemSummary, toProblem } from "../../../../shared/ui/forms/problem-summary";
import { purchasingSearchSchema } from "../../../../features/purchasing/purchasing-search";

export const Route = createFileRoute("/_authenticated/purchasing/invoices/$invoiceId")({
  validateSearch: purchasingSearchSchema,
  component: SupplierInvoiceDetailPage,
});

function SupplierInvoiceDetailPage() {
  const { invoiceId } = Route.useParams();
  const search = Route.useSearch();
  const invoice = useQuery({
    queryKey: ["purchasing", "invoice", invoiceId],
    queryFn: () => fetchSupplierInvoiceDetail(invoiceId),
  });
  if (invoice.isPending) return <LoadingState label="Loading supplier invoice" />;
  if (invoice.isError) return <ProblemSummary problem={toProblem(invoice.error)} />;
  return (
    <main className="mx-auto max-w-5xl p-4">
      <SupplierInvoiceDetail
        invoice={invoice.data}
        {...(search.status ? { statusFilter: search.status } : {})}
        {...(search.supplierId ? { supplierFilter: search.supplierId } : {})}
      />
    </main>
  );
}
