import { Link } from "@tanstack/react-router";
import type { fetchPurchaseOrderDetail } from "../api/purchasing-api";

export function PurchaseOrderDetail({
  order,
  statusFilter,
  supplierFilter,
}: {
  order: Awaited<ReturnType<typeof fetchPurchaseOrderDetail>>;
  statusFilter?: string;
  supplierFilter?: string;
}) {
  const returnSearch = {
    tab: "orders" as const,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(supplierFilter ? { supplierId: supplierFilter } : {}),
  };
  return (
    <article className="space-y-5" aria-label="Purchase order details">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {order.supplierName} · deliver to {order.locationName}
        </p>
        <h1 className="text-2xl font-semibold">
          Purchase order {order.id.slice(0, 8)}
        </h1>
        <p>
          Status: {order.status} · Total: {order.total}
        </p>
        {order.notes ? <p>{order.notes}</p> : null}
      </header>
      <section aria-labelledby="purchase-order-lines-heading" className="space-y-2">
        <h2 id="purchase-order-lines-heading" className="text-lg font-medium">
          Order lines
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Ordered</th>
                <th scope="col">Received</th>
                <th scope="col">Damaged</th>
                <th scope="col">Outstanding</th>
                <th scope="col">Unit cost</th>
                <th scope="col">Line total</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((line) => (
                <tr key={line.id}>
                  <th scope="row">{line.description}</th>
                  <td>{line.orderedQty}</td>
                  <td>{line.receivedQty}</td>
                  <td>{line.damagedQty}</td>
                  <td>{line.outstandingQty}</td>
                  <td>{line.unitCost}</td>
                  <td>{line.lineTotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Related receipts</h2>
        {order.receipts.length ? (
          <ul>
            {order.receipts.map((receipt) => (
              <li key={receipt.id}>
                <Link
                  to="/purchasing/receipts/$receiptId"
                  params={{ receiptId: receipt.id }}
                  search={returnSearch}
                >
                  {receipt.number}
                </Link>{" "}
                · {receipt.status}
              </li>
            ))}
          </ul>
        ) : (
          <p>No goods receipts yet.</p>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Supplier invoices</h2>
        {order.invoices.length ? (
          <ul>
            {order.invoices.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  to="/purchasing/invoices/$invoiceId"
                  params={{ invoiceId: invoice.id }}
                  search={returnSearch}
                >
                  {invoice.number}
                </Link>{" "}
                · {invoice.status}
              </li>
            ))}
          </ul>
        ) : (
          <p>No supplier invoices yet.</p>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Order history</h2>
        <ol className="list-inside list-disc">
          {order.history.map((entry, index) => (
            <li key={`${String(index)}:${entry}`}>{entry}</li>
          ))}
        </ol>
      </section>
      <p>
        Available actions:{" "}
        {order.allowedActions.length
          ? order.allowedActions.join(", ")
          : "No further actions"}
      </p>
      <Link to="/purchasing" search={returnSearch}>
        Back to purchasing
      </Link>
    </article>
  );
}
