import { Link } from "@tanstack/react-router";
import { AfterSalePanel } from "../after-sale/after-sale-panel";
import type { SaleRecord } from "./api/sales-api";
import type { ProductRecord } from "../../catalogue/products/api/products-api";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { LoadingState } from "../../../shared/ui/states/ui-state";

export function SaleDetail({
  sale,
  products,
  shift,
  shiftsPending,
}: {
  sale: SaleRecord;
  products: ProductRecord[];
  shift?: { id: string; registerId: string };
  shiftsPending: boolean;
}) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
      <Link to="/sales" search={(previous) => previous} className="w-fit underline">
        Back to sales history
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Sale details</h1>
          <p className="text-sm text-muted-foreground">
            Sale {sale.id} · {sale.status} ·{" "}
            {new Date(sale.occurredAt).toLocaleString()}
          </p>
        </div>
        <p className="text-lg font-semibold">{formatGhanaMoney(sale.grandTotal)}</p>
      </header>
      <section aria-labelledby="sale-items-heading" className="flex flex-col gap-2">
        <h2 id="sale-items-heading" className="text-lg font-medium">
          Items and return eligibility
        </h2>
        <ul className="flex flex-col gap-2">
          {sale.lines.map((line) => (
            <li key={line.id} className="rounded-md border p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  {line.productName} · {line.qty} sold · {line.qtyReturned} returned ·{" "}
                  {line.qtyReturnable ?? "check eligibility"} returnable
                </span>
                <span>{formatGhanaMoney(line.lineTotal)}</span>
              </div>
              {line.blockerCodes.length ? (
                <p className="text-sm text-muted-foreground">
                  {line.blockerCodes.join(", ")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      {shiftsPending ? (
        <LoadingState label="Checking the open shift at this sale location" />
      ) : shift ? (
        <AfterSalePanel
          initialSale={sale}
          registerId={shift.registerId}
          shiftId={shift.id}
          products={products}
          showLookup={false}
        />
      ) : (
        <section className="rounded-md border p-4" aria-live="polite">
          <h2 className="font-medium">After-sale actions need an open shift</h2>
          <p className="text-sm text-muted-foreground">
            This sale stays open here. Open a shift at its location, then return to
            finish a receipt, return, exchange, or void.
          </p>
          <Link
            to="/registers"
            search={{ tab: "overview" }}
            className="mt-2 inline-flex min-h-11 items-center underline"
          >
            Open registers
          </Link>
        </section>
      )}
    </main>
  );
}
