import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { fetchSale } from "../../../features/pos/sales/api/sales-api";
import { fetchProducts } from "../../../features/catalogue/products/api/products-api";
import { useOpenShifts } from "../../../features/registers/shifts/use-open-shifts";
import { SaleDetail } from "../../../features/pos/sales/sale-detail";

export const Route = createFileRoute("/_authenticated/sales/$saleId")({
  component: SaleDetailPage,
});

function SaleDetailPage() {
  const { saleId } = Route.useParams();
  const sale = useQuery({
    queryKey: ["sale", saleId],
    queryFn: () => fetchSale(saleId),
  });
  const products = useQuery({
    queryKey: ["products", "after-sale", sale.data?.locationId],
    queryFn: () => fetchProducts({ pageSize: 200 }),
    enabled: Boolean(sale.data),
  });
  const shifts = useOpenShifts({
    enabled: Boolean(sale.data),
    ...(sale.data?.locationId ? { locationId: sale.data.locationId } : {}),
  });

  if (sale.isPending) return <LoadingState label="Loading sale details" />;
  if (sale.isError) return <ProblemSummary problem={toProblem(sale.error)} />;
  const activeShift = shifts.entries[0]?.shift;
  return (
    <SaleDetail
      sale={sale.data}
      products={products.data?.items ?? []}
      {...(activeShift ? { shift: activeShift } : {})}
      shiftsPending={shifts.isPending}
    />
  );
}
