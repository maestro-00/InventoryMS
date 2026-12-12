import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "../../../shared/ui/button";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import type { ProductRecord } from "../../catalogue/products/api/products-api";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { formatUtcDateTime } from "../../../shared/utils/date-time";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";
import type { SaleRecord } from "../sales/api/sales-api";
import { fetchHeldSale, fetchHeldSales } from "./api/held-sales-api";
import { detectHeldSaleDrift } from "./held-sale-drift";

export function HeldSalesPanel({
  products,
  stockByProduct,
  hasCurrentCart = false,
  onRecall,
}: {
  products: ProductRecord[];
  stockByProduct: Map<string, string>;
  hasCurrentCart?: boolean;
  onRecall: (sale: SaleRecord) => void;
}) {
  const { confirm, dialog } = useConfirmDialog();
  const held = useQuery({
    queryKey: ["held-sales"],
    queryFn: fetchHeldSales,
  });
  const recall = useMutation({
    mutationFn: (id: string) => fetchHeldSale(id),
    onSuccess: (sale) => {
      onRecall(sale);
    },
  });

  if (held.isPending) return <LoadingState label="Loading held sales" />;
  if (held.isError) return <ProblemSummary problem={toProblem(held.error)} />;

  const recalling = recall.data;
  const drift = recalling
    ? detectHeldSaleDrift({ held: recalling, products, stockByProduct })
    : [];

  return (
    <section className="flex flex-col gap-3" aria-label="Held sales">
      <h2 className="text-lg font-semibold">Held sales</h2>
      {held.data.length === 0 ? <p>No held sales.</p> : null}
      <ul className="flex flex-col gap-2">
        {held.data.map((sale) => (
          <li key={sale.id} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium">
                {sale.lines
                  .slice(0, 2)
                  .map((line) => line.productName)
                  .join(", ")}
                {sale.lines.length > 2
                  ? ` and ${String(sale.lines.length - 2)} more`
                  : ""}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatGhanaMoney(sale.grandTotal)} · {sale.lines.length} items · saved{" "}
                {formatUtcDateTime(sale.occurredAt)}
              </p>
              <p className="text-xs text-muted-foreground">
                Original location and till are retained when resumed.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={recall.isPending}
              onClick={() => {
                const resume = () => {
                  recall.mutate(sale.id);
                };
                if (hasCurrentCart) {
                  confirm({
                    title: "Replace the current cart with this held sale?",
                    description:
                      "Your current unsaved cart and edits will be discarded. The held sale stays saved on the server and keeps its original location and till.",
                    actionLabel: "Discard cart and resume",
                    cancelLabel: "Keep current sale",
                    onConfirm: resume,
                  });
                } else {
                  resume();
                }
              }}
            >
              {recall.isPending ? "Loading held sale…" : "Resume held sale"}
            </Button>
          </li>
        ))}
      </ul>
      {drift.some((item) => item.kind === "price") ? (
        <p role="status">The catalogue price has changed since this sale was held.</p>
      ) : null}
      {drift
        .filter((item) => item.kind !== "price")
        .map((item) => (
          <p key={`${item.kind}-${item.productName}`} role="status">
            {item.detail}
          </p>
        ))}
      {dialog}
    </section>
  );
}
