import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchPurchaseOrderDetail } from "../../../../features/purchasing/api/purchasing-api";
import { PurchaseOrderDetail } from "../../../../features/purchasing/orders/purchase-order-detail";
import { LoadingState } from "../../../../shared/ui/states/ui-state";
import { ProblemSummary, toProblem } from "../../../../shared/ui/forms/problem-summary";
import { purchasingSearchSchema } from "../../../../features/purchasing/purchasing-search";

export const Route = createFileRoute("/_authenticated/purchasing/orders/$orderId")({
  validateSearch: purchasingSearchSchema,
  component: PurchaseOrderDetailPage,
});

function PurchaseOrderDetailPage() {
  const { orderId } = Route.useParams();
  const search = Route.useSearch();
  const order = useQuery({
    queryKey: ["purchasing", "order", orderId],
    queryFn: () => fetchPurchaseOrderDetail(orderId),
  });
  if (order.isPending) return <LoadingState label="Loading purchase order" />;
  if (order.isError) return <ProblemSummary problem={toProblem(order.error)} />;
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PurchaseOrderDetail
        order={order.data}
        {...(search.status ? { statusFilter: search.status } : {})}
        {...(search.supplierId ? { supplierFilter: search.supplierId } : {})}
      />
    </main>
  );
}
