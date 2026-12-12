import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  cancelPurchaseOrder,
  fetchPurchaseOrderDetail,
  fetchSuppliers,
  submitPurchaseOrder,
  type PurchaseOrderRecord,
} from "../api/purchasing-api";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { fetchLocations } from "../../inventory/locations/api/locations-api";
import { PurchaseOrderDraftEditor } from "./purchase-order-draft-editor";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";

export function PurchaseOrderDetail({
  order,
  statusFilter,
  supplierFilter,
}: {
  order: Awaited<ReturnType<typeof fetchPurchaseOrderDetail>>;
  statusFilter?: string;
  supplierFilter?: string;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const { confirm, dialog } = useConfirmDialog();
  const suppliers = useQuery({
    queryKey: ["purchasing", "suppliers"],
    queryFn: fetchSuppliers,
    enabled: editing,
  });
  const locations = useQuery({
    queryKey: ["inventory", "locations"],
    queryFn: fetchLocations,
    enabled: editing,
  });
  const products = useQuery({
    queryKey: ["catalogue", "products", "purchase-order-editor"],
    queryFn: () => fetchProducts({ pageSize: 200 }),
    enabled: editing,
  });
  const action = useMutation({
    mutationFn: async (kind: "submit" | "cancel") =>
      kind === "submit"
        ? submitPurchaseOrder(order.id)
        : cancelPurchaseOrder(order.id, cancelReason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["purchasing", "order", order.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["purchasing", "orders"] });
    },
  });
  const draftRecord: PurchaseOrderRecord = {
    id: order.id,
    supplierId: order.supplierId,
    deliverToLocationId: order.deliverToLocationId,
    status: order.status,
    origin: order.origin,
    originReferenceId: order.originReferenceId,
    requiredBy: order.requiredBy,
    notes: order.notes,
    total: order.total,
    etag: `"${order.version}"`,
    lines: order.lines.map(
      ({
        id,
        productId,
        variantId,
        description,
        orderedQty,
        receivedQty,
        damagedQty,
        unitCost,
      }) => ({
        id,
        productId,
        variantId,
        description,
        orderedQty,
        receivedQty,
        damagedQty,
        unitCost,
      }),
    ),
  };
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
      {order.allowedActions.length ? (
        <section aria-label="Purchase order actions" className="space-y-3">
          <h2 className="text-lg font-medium">Actions</h2>
          {action.error ? <ProblemSummary problem={toProblem(action.error)} /> : null}
          <div className="flex flex-wrap gap-2">
            {order.allowedActions.includes("edit") ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditing((value) => !value);
                }}
              >
                {editing ? "Close editor" : "Edit draft"}
              </Button>
            ) : null}
            {order.allowedActions.includes("submit") ? (
              <Button
                type="button"
                disabled={action.isPending}
                onClick={() => {
                  action.mutate("submit");
                }}
              >
                Submit for approval
              </Button>
            ) : null}
            {order.allowedActions.includes("cancel") ? (
              <>
                <TextField
                  label="Cancellation reason"
                  value={cancelReason}
                  onChange={(event) => {
                    setCancelReason(event.target.value);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.isPending || !cancelReason.trim()}
                  onClick={() => {
                    confirm({
                      title: "Cancel this purchase order?",
                      actionLabel: "Cancel order",
                      onConfirm: () => {
                        action.mutate("cancel");
                      },
                    });
                  }}
                >
                  Cancel order
                </Button>
              </>
            ) : null}
          </div>
          {editing && suppliers.data && locations.data && products.data ? (
            <PurchaseOrderDraftEditor
              order={draftRecord}
              suppliers={suppliers.data.map(({ id, name }) => ({ id, name }))}
              locations={locations.data.map(({ id, name }) => ({ id, name }))}
              products={products.data.items.map(({ id, name }) => ({ id, name }))}
              onSaved={async () => {
                setEditing(false);
                await queryClient.invalidateQueries({
                  queryKey: ["purchasing", "order", order.id],
                });
                await queryClient.invalidateQueries({
                  queryKey: ["purchasing", "orders"],
                });
              }}
            />
          ) : null}
          {editing && (suppliers.isError || locations.isError || products.isError) ? (
            <p role="alert">
              Could not load the data needed to edit this draft. Close the editor and
              try again.
            </p>
          ) : null}
        </section>
      ) : (
        <p>No further actions are available for this order.</p>
      )}
      {dialog}
      <Link to="/purchasing" search={returnSearch}>
        Back to purchasing
      </Link>
    </article>
  );
}
