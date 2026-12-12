import { Link } from "@tanstack/react-router";
import type { fetchSupplierInvoiceDetail } from "../api/purchasing-api";

export function SupplierInvoiceDetail({
  invoice,
  statusFilter,
  supplierFilter,
}: {
  invoice: Awaited<ReturnType<typeof fetchSupplierInvoiceDetail>>;
  statusFilter?: string;
  supplierFilter?: string;
}) {
  const returnSearch = {
    tab: "orders" as const,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(supplierFilter ? { supplierId: supplierFilter } : {}),
  };
  return (
    <article className="space-y-5" aria-label="Supplier invoice details">
      <header>
        <p>{invoice.supplierName}</p>
        <h1 className="text-2xl font-semibold">
          Supplier invoice {invoice.invoiceNumber}
        </h1>
        <p>
          Invoice date {new Date(invoice.invoiceDate).toLocaleDateString()} · Total{" "}
          {invoice.totalAmount}
        </p>
        {invoice.hasPriceVariance ? (
          <p role="status">
            Price difference flagged; review invoice lines against the order.
          </p>
        ) : (
          <p>Invoice lines match ordered prices.</p>
        )}
      </header>
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Matched lines</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Quantity</th>
                <th scope="col">Invoice price</th>
                <th scope="col">Ordered price</th>
                <th scope="col">Variance</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.id}>
                  <th scope="row">{line.productName}</th>
                  <td>{line.quantity}</td>
                  <td>{line.unitPrice}</td>
                  <td>{line.orderedUnitCost ?? "—"}</td>
                  <td>
                    {line.varianceAmount}
                    {line.hasVariance ? " · review" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {invoice.purchaseOrderId ? (
        <Link
          to="/purchasing/orders/$orderId"
          params={{ orderId: invoice.purchaseOrderId }}
          search={returnSearch}
        >
          Open purchase order {invoice.purchaseOrderNumber}
        </Link>
      ) : (
        <p>This invoice is not linked to a purchase order.</p>
      )}
    </article>
  );
}
