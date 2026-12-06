import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  createPurchaseOrder,
  fetchPurchaseOrders,
  rejectPurchaseOrder,
  submitPurchaseOrder,
  type PurchaseOrderRecord,
} from "../api/purchasing-api";
import { nextActionLabel } from "./purchase-order-state";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { OrderActions } from "./order-actions";
import { OrderDocument } from "./order-document";
import { CloseShortForm } from "./close-short";
import { PurchaseOrderDraftEditor } from "./purchase-order-draft-editor";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";

export function PurchaseOrderWorkspace({
  suppliers,
  locations,
  products,
  onSelectOrder,
  initialStatus,
  onStatusChange,
  initialSupplierFilter,
  onSupplierFilterChange,
}: {
  suppliers: Array<{ id: string; name: string }>;
  locations: Array<{ id: string; name: string }>;
  products: Array<{ id: string; name: string }>;
  onSelectOrder?: (order: PurchaseOrderRecord) => void;
  initialStatus?: string;
  onStatusChange?: (status: string) => void;
  initialSupplierFilter?: string;
  onSupplierFilterChange?: (supplierId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [locationId, setLocationId] = useState("");
  const [selected, setSelected] = useState<PurchaseOrderRecord | null>(null);
  const effectiveLocationId = locationId || locations[0]?.id || "";
  const status = initialStatus ?? "";
  const supplierFilter = initialSupplierFilter ?? "";
  const session = sessionManager.getSnapshot();
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: effectiveLocationId,
    }),
    [session?.userId, session?.tenantId, effectiveLocationId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "purchaseOrder" as const,
      recordId: "new-purchase-order",
      locationId: effectiveLocationId,
    }),
    [effectiveLocationId],
  );
  const draft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ready: Boolean(
      session &&
      effectiveLocationId &&
      (!session.locationScope.length ||
        session.locationScope.includes(effectiveLocationId)),
    ),
  });
  const restoredValues =
    draft.values?.purchaseOrderId === "new-purchase-order" ? draft.values : null;
  const [supplierId, setSupplierId] = useState(
    typeof restoredValues?.supplierId === "string" &&
      suppliers.some((item) => item.id === restoredValues.supplierId)
      ? restoredValues.supplierId
      : "",
  );
  const [lines, setLines] = useState(() => {
    if (!Array.isArray(restoredValues?.lines))
      return [{ productId: products[0]?.id ?? "", qty: "20", unitCost: "6.00" }];
    const restored = restoredValues.lines.flatMap((value) => {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        return [];
      const line = value as Record<string, unknown>;
      return typeof line.productId === "string" &&
        products.some((item) => item.id === line.productId) &&
        typeof line.orderedQty === "string" &&
        typeof line.unitCost === "string"
        ? [
            {
              productId: line.productId,
              qty: line.orderedQty,
              unitCost: line.unitCost,
            },
          ]
        : [];
    });
    return restored.length
      ? restored
      : [{ productId: products[0]?.id ?? "", qty: "20", unitCost: "6.00" }];
  });
  const effectiveSupplierId = supplierId || suppliers[0]?.id || "";
  const estimatedTotal = lines.reduce(
    (total, line) => total + (Number(line.qty) || 0) * (Number(line.unitCost) || 0),
    0,
  );

  const orders = useQuery({
    queryKey: ["purchasing", "orders", status, supplierFilter],
    queryFn: () =>
      fetchPurchaseOrders({
        ...(status ? { status } : {}),
        ...(supplierFilter ? { supplierId: supplierFilter } : {}),
      }),
  });

  const create = useMutation({
    mutationFn: createPurchaseOrder,
    onSuccess: async (order) => {
      draft.clear();
      await queryClient.invalidateQueries({ queryKey: ["purchasing", "orders"] });
      setSelected(order);
      onSelectOrder?.(order);
    },
  });

  const problem = toProblem(create.error ?? orders.error);
  return (
    <section aria-label="Purchase orders" className="space-y-4">
      <h2>Purchase orders</h2>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved purchase-order draft.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard stale draft
          </Button>
        </div>
      ) : null}
      <SelectField
        label="Filter status"
        value={status}
        options={[
          { value: "", label: "All" },
          { value: "Draft", label: "Draft" },
          { value: "AwaitingApproval", label: "Awaiting approval" },
          { value: "Sent", label: "Sent" },
          { value: "PartiallyReceived", label: "Partially received" },
          { value: "FullyReceived", label: "Fully received" },
          { value: "Closed", label: "Closed" },
        ]}
        onChange={(event) => {
          const nextStatus = event.target.value;
          onStatusChange?.(nextStatus);
        }}
      />
      <SelectField
        label="Filter supplier"
        value={supplierFilter}
        options={[
          { value: "", label: "All suppliers" },
          ...suppliers.map((supplier) => ({
            value: supplier.id,
            label: supplier.name,
          })),
        ]}
        onChange={(event) => {
          onSupplierFilterChange?.(event.target.value);
        }}
      />
      <form
        className="grid gap-3 md:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({
            supplierId: effectiveSupplierId,
            deliverToLocationId: effectiveLocationId,
            lines: lines.map((line) => ({
              productId: line.productId,
              description:
                products.find((product) => product.id === line.productId)?.name ??
                "Item",
              orderedQty: line.qty,
              unitCost: line.unitCost,
            })),
          });
        }}
      >
        <SelectField
          label="Supplier"
          required
          value={effectiveSupplierId}
          options={suppliers.map((supplier) => ({
            value: supplier.id,
            label: supplier.name,
          }))}
          onChange={(event) => {
            setSupplierId(event.target.value);
            draft.save({
              purchaseOrderId: "new-purchase-order",
              supplierId: event.target.value,
              locationId: effectiveLocationId,
              lines: lines.map((line) => ({
                productId: line.productId,
                orderedQty: line.qty,
                unitCost: line.unitCost,
              })),
            });
          }}
        />
        <SelectField
          label="Deliver to"
          required
          value={effectiveLocationId}
          options={locations.map((location) => ({
            value: location.id,
            label: location.name,
          }))}
          onChange={(event) => {
            const nextLocationId = event.target.value;
            draft.guard(() => {
              setLocationId(nextLocationId);
              draft.clear();
            });
          }}
        />
        <div className="space-y-3 md:col-span-2">
          {lines.map((line, index) => (
            <fieldset
              key={index}
              className="grid gap-3 rounded border p-3 md:grid-cols-2"
            >
              <legend className="px-1">Order line {index + 1}</legend>
              <SelectField
                label={`Product line ${String(index + 1)}`}
                required
                value={line.productId}
                options={products.map((product) => ({
                  value: product.id,
                  label: product.name,
                }))}
                onChange={(event) => {
                  setLines((current) => {
                    const next = current.map((entry, row) =>
                      row === index
                        ? { ...entry, productId: event.target.value }
                        : entry,
                    );
                    draft.save({
                      purchaseOrderId: "new-purchase-order",
                      supplierId: effectiveSupplierId,
                      locationId: effectiveLocationId,
                      lines: next.map((line) => ({
                        productId: line.productId,
                        orderedQty: line.qty,
                        unitCost: line.unitCost,
                      })),
                    });
                    return next;
                  });
                }}
              />
              <TextField
                label={`Ordered qty line ${String(index + 1)}`}
                required
                inputMode="decimal"
                value={line.qty}
                onChange={(event) => {
                  setLines((current) => {
                    const next = current.map((entry, row) =>
                      row === index ? { ...entry, qty: event.target.value } : entry,
                    );
                    draft.save({
                      purchaseOrderId: "new-purchase-order",
                      supplierId: effectiveSupplierId,
                      locationId: effectiveLocationId,
                      lines: next.map((line) => ({
                        productId: line.productId,
                        orderedQty: line.qty,
                        unitCost: line.unitCost,
                      })),
                    });
                    return next;
                  });
                }}
              />
              <TextField
                label={`Unit cost line ${String(index + 1)}`}
                required
                inputMode="decimal"
                value={line.unitCost}
                onChange={(event) => {
                  setLines((current) => {
                    const next = current.map((entry, row) =>
                      row === index
                        ? { ...entry, unitCost: event.target.value }
                        : entry,
                    );
                    draft.save({
                      purchaseOrderId: "new-purchase-order",
                      supplierId: effectiveSupplierId,
                      locationId: effectiveLocationId,
                      lines: next.map((line) => ({
                        productId: line.productId,
                        orderedQty: line.qty,
                        unitCost: line.unitCost,
                      })),
                    });
                    return next;
                  });
                }}
              />
              {lines.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setLines((current) => {
                      const next = current.filter((_, row) => row !== index);
                      draft.save({
                        purchaseOrderId: "new-purchase-order",
                        supplierId: effectiveSupplierId,
                        locationId: effectiveLocationId,
                        lines: next.map((line) => ({
                          productId: line.productId,
                          orderedQty: line.qty,
                          unitCost: line.unitCost,
                        })),
                      });
                      return next;
                    });
                  }}
                >
                  Remove line {index + 1}
                </Button>
              ) : null}
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLines((current) => {
                  const next = [
                    ...current,
                    { productId: products[0]?.id ?? "", qty: "1", unitCost: "0.00" },
                  ];
                  draft.save({
                    purchaseOrderId: "new-purchase-order",
                    supplierId: effectiveSupplierId,
                    locationId: effectiveLocationId,
                    lines: next.map((line) => ({
                      productId: line.productId,
                      orderedQty: line.qty,
                      unitCost: line.unitCost,
                    })),
                  });
                  return next;
                });
              }}
            >
              Add order line
            </Button>
            <p aria-live="polite">Estimated draft total: {estimatedTotal.toFixed(2)}</p>
            <Button type="submit">Create draft purchase order</Button>
          </div>
        </div>
      </form>
      {draft.dialog}

      <table>
        <caption>Paged purchase orders</caption>
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Status</th>
            <th scope="col">Total</th>
            <th scope="col">Next</th>
          </tr>
        </thead>
        <tbody>
          {(orders.data?.items ?? []).map((order) => (
            <tr key={order.id}>
              <td>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(order);
                    onSelectOrder?.(order);
                  }}
                >
                  {order.id.slice(0, 8)}
                </button>
                <span aria-hidden="true"> · </span>
                <a
                  href={`/purchasing/orders/${encodeURIComponent(order.id)}?tab=orders${status ? `&status=${encodeURIComponent(status)}` : ""}${supplierFilter ? `&supplierId=${encodeURIComponent(supplierFilter)}` : ""}`}
                >
                  Open saved order
                </a>
              </td>
              <td>{order.status}</td>
              <td>{order.total}</td>
              <td>{nextActionLabel(order.status) ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {selected ? (
        <div className="space-y-4" aria-label="Selected purchase order">
          {selected.status === "Draft" ? (
            <PurchaseOrderDraftEditor
              key={`${selected.id}:${selected.etag ?? ""}`}
              order={selected}
              suppliers={suppliers}
              locations={locations}
              products={products}
              onSaved={async (saved) => {
                setSelected(saved);
                onSelectOrder?.(saved);
                await queryClient.invalidateQueries({
                  queryKey: ["purchasing", "orders"],
                });
              }}
            />
          ) : null}
          <OrderActions
            order={selected}
            onChanged={async (order) => {
              setSelected(order);
              await queryClient.invalidateQueries({
                queryKey: ["purchasing", "orders"],
              });
            }}
          />
          <OrderDocument orderId={selected.id} />
          <CloseShortForm
            order={selected}
            onClosed={async (order) => {
              setSelected(order);
              await queryClient.invalidateQueries({
                queryKey: ["purchasing", "orders"],
              });
            }}
          />
        </div>
      ) : null}
    </section>
  );
}

export async function runOrderAction(
  order: PurchaseOrderRecord,
  action: "submit" | "approve" | "reject" | "cancel",
  reason?: string,
) {
  if (action === "submit") return submitPurchaseOrder(order.id);
  if (action === "approve") return approvePurchaseOrder(order.id);
  if (action === "reject") return rejectPurchaseOrder(order.id);
  return cancelPurchaseOrder(order.id, reason ?? "Cancelled by buyer");
}
