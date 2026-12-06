import { Link } from "@tanstack/react-router";
import type { fetchGoodsReceiptDetail } from "../api/purchasing-api";

export function GoodsReceiptDetail({
  receipt,
  statusFilter,
  supplierFilter,
}: {
  receipt: Awaited<ReturnType<typeof fetchGoodsReceiptDetail>>;
  statusFilter?: string;
  supplierFilter?: string;
}) {
  const returnSearch = {
    tab: "orders" as const,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(supplierFilter ? { supplierId: supplierFilter } : {}),
  };
  return (
    <article className="space-y-5" aria-label="Goods receipt details">
      <header>
        <p>
          {receipt.supplierName} · {receipt.locationName}
        </p>
        <h1 className="text-2xl font-semibold">
          Goods receipt {receipt.receiptNumber}
        </h1>
        <p>
          Received {new Date(receipt.receivedAt).toLocaleString()} · Purchase order{" "}
          {receipt.purchaseOrderNumber}
        </p>
      </header>
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Received lines</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Saleable</th>
                <th scope="col">Damaged</th>
                <th scope="col">Accepted</th>
                <th scope="col">Batch</th>
                <th scope="col">Expiry</th>
                <th scope="col">Unit cost</th>
              </tr>
            </thead>
            <tbody>
              {receipt.lines.map((line) => (
                <tr key={line.id}>
                  <th scope="row">{line.productName}</th>
                  <td>{line.receivedQty}</td>
                  <td>{line.damagedQty}</td>
                  <td>{line.acceptedQty}</td>
                  <td>{line.batchNumber ?? "—"}</td>
                  <td>
                    {line.expiresAt
                      ? new Date(line.expiresAt).toLocaleDateString()
                      : "—"}
                  </td>
                  <td>{line.unitCost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h2 className="text-lg font-medium">Linked invoices</h2>
        {receipt.invoices.length ? (
          <ul>
            {receipt.invoices.map((invoice) => (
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
          <p>No linked invoices.</p>
        )}
      </section>
      <Link
        to="/purchasing/orders/$orderId"
        params={{ orderId: receipt.purchaseOrderId }}
        search={returnSearch}
      >
        Open purchase order
      </Link>
    </article>
  );
}
