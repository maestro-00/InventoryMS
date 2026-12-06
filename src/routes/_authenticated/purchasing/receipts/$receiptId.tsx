import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchGoodsReceiptDetail } from "../../../../features/purchasing/api/purchasing-api";
import { GoodsReceiptDetail } from "../../../../features/purchasing/receipts/goods-receipt-detail";
import { LoadingState } from "../../../../shared/ui/states/ui-state";
import { ProblemSummary, toProblem } from "../../../../shared/ui/forms/problem-summary";
import { purchasingSearchSchema } from "../../../../features/purchasing/purchasing-search";

export const Route = createFileRoute("/_authenticated/purchasing/receipts/$receiptId")({
  validateSearch: purchasingSearchSchema,
  component: GoodsReceiptDetailPage,
});

function GoodsReceiptDetailPage() {
  const { receiptId } = Route.useParams();
  const search = Route.useSearch();
  const receipt = useQuery({
    queryKey: ["purchasing", "receipt", receiptId],
    queryFn: () => fetchGoodsReceiptDetail(receiptId),
  });
  if (receipt.isPending) return <LoadingState label="Loading goods receipt" />;
  if (receipt.isError) return <ProblemSummary problem={toProblem(receipt.error)} />;
  return (
    <main className="mx-auto max-w-5xl p-4">
      <GoodsReceiptDetail
        receipt={receipt.data}
        {...(search.status ? { statusFilter: search.status } : {})}
        {...(search.supplierId ? { supplierFilter: search.supplierId } : {})}
      />
    </main>
  );
}
