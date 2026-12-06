import { useMemo, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  updatePurchaseOrderDraft,
  type PurchaseOrderRecord,
} from "../api/purchasing-api";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";

type EditableLine = {
  productId: string;
  description: string;
  orderedQty: string;
  unitCost: string;
};

export function PurchaseOrderDraftEditor({
  order,
  suppliers,
  locations,
  products,
  onSaved,
}: {
  order: PurchaseOrderRecord;
  suppliers: Array<{ id: string; name: string }>;
  locations: Array<{ id: string; name: string }>;
  products: Array<{ id: string; name: string }>;
  onSaved: (order: PurchaseOrderRecord) => void | Promise<void>;
}) {
  const [locationId, setLocationId] = useState(order.deliverToLocationId);
  const session = sessionManager.getSnapshot();
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const identity = useMemo(
    () => ({ formKind: "purchaseOrder" as const, recordId: order.id, locationId }),
    [order.id, locationId],
  );
  const sessionDraft = useSessionFormDraft({
    scope,
    identity,
    ...(order.etag ? { baseVersion: order.etag } : {}),
    ready: Boolean(
      session &&
      order.etag &&
      locationId &&
      (!session.locationScope.length || session.locationScope.includes(locationId)),
    ),
  });
  const restored =
    sessionDraft.values?.purchaseOrderId === order.id ? sessionDraft.values : null;
  const restoredLines = Array.isArray(restored?.lines)
    ? restored.lines.flatMap((value) => {
        if (typeof value !== "object" || value === null || Array.isArray(value))
          return [];
        const line = value as Record<string, unknown>;
        if (
          typeof line.productId !== "string" ||
          !products.some((item) => item.id === line.productId) ||
          typeof line.orderedQty !== "string" ||
          typeof line.unitCost !== "string"
        )
          return [];
        return [
          {
            productId: line.productId,
            description:
              typeof line.description === "string" ? line.description : "Item",
            orderedQty: line.orderedQty,
            unitCost: line.unitCost,
          },
        ];
      })
    : [];
  const [supplierId, setSupplierId] = useState(
    typeof restored?.supplierId === "string" &&
      suppliers.some((item) => item.id === restored.supplierId)
      ? restored.supplierId
      : order.supplierId,
  );
  const [notes, setNotes] = useState(
    typeof restored?.notes === "string" ? restored.notes : (order.notes ?? ""),
  );
  const [lines, setLines] = useState<EditableLine[]>(() =>
    restoredLines.length
      ? restoredLines
      : order.lines.map((line) => ({
          productId: line.productId,
          description: line.description,
          orderedQty: line.orderedQty,
          unitCost: line.unitCost,
        })),
  );

  const mutation = useMutation({
    mutationFn: () => {
      if (!order.etag) throw new Error("Reload this order before editing it.");
      return updatePurchaseOrderDraft(
        order.id,
        { supplierId, deliverToLocationId: locationId, notes, lines },
        order.etag,
      );
    },
    onSuccess: async (saved) => {
      sessionDraft.clear();
      await onSaved(saved);
    },
  });
  const problem = toProblem(mutation.error);
  const estimatedTotal = useMemo(
    () =>
      lines.reduce(
        (sum, line) => sum + Number(line.orderedQty || 0) * Number(line.unitCost || 0),
        0,
      ),
    [lines],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <form
      aria-label="Edit draft purchase order"
      className="space-y-3 rounded border p-3"
      onSubmit={submit}
    >
      <h3 className="font-medium">Edit draft order</h3>
      {sessionDraft.status === "restored" ? (
        <p role="status">Recovered your unsaved draft changes.</p>
      ) : null}
      {sessionDraft.status === "stale" ? (
        <div role="alert">
          <p>{sessionDraft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={sessionDraft.clear}>
            Discard stale draft
          </Button>
        </div>
      ) : null}
      {sessionDraft.storageWarning && sessionDraft.status === "unavailable" ? (
        <p role="status">{sessionDraft.storageWarning}</p>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      <SelectField
        label="Draft supplier"
        required
        value={supplierId}
        options={suppliers.map((item) => ({ value: item.id, label: item.name }))}
        onChange={(event) => {
          setSupplierId(event.target.value);
          sessionDraft.save({
            purchaseOrderId: order.id,
            supplierId: event.target.value,
            locationId,
            lines,
            notes,
          });
        }}
      />
      <SelectField
        label="Draft delivery location"
        required
        value={locationId}
        options={locations.map((item) => ({ value: item.id, label: item.name }))}
        onChange={(event) => {
          const nextLocationId = event.target.value;
          sessionDraft.guard(() => {
            sessionDraft.clear();
            setLocationId(nextLocationId);
          });
        }}
      />
      {lines.map((line, index) => (
        <fieldset key={index} className="grid gap-3 rounded border p-3 md:grid-cols-2">
          <legend className="px-1">Order line {index + 1}</legend>
          <SelectField
            label={`Draft product line ${String(index + 1)}`}
            required
            value={line.productId}
            options={products.map((item) => ({ value: item.id, label: item.name }))}
            onChange={(event) => {
              setLines((current) => {
                const next = current.map((item, row) =>
                  row === index
                    ? {
                        ...item,
                        productId: event.target.value,
                        description:
                          products.find((product) => product.id === event.target.value)
                            ?.name ?? "Item",
                      }
                    : item,
                );
                sessionDraft.save({
                  purchaseOrderId: order.id,
                  supplierId,
                  locationId,
                  lines: next,
                  notes,
                });
                return next;
              });
            }}
          />
          <TextField
            label={`Draft quantity line ${String(index + 1)}`}
            required
            inputMode="decimal"
            value={line.orderedQty}
            onChange={(event) => {
              setLines((current) => {
                const next = current.map((item, row) =>
                  row === index ? { ...item, orderedQty: event.target.value } : item,
                );
                sessionDraft.save({
                  purchaseOrderId: order.id,
                  supplierId,
                  locationId,
                  lines: next,
                  notes,
                });
                return next;
              });
            }}
          />
          <TextField
            label={`Draft unit cost line ${String(index + 1)}`}
            required
            inputMode="decimal"
            value={line.unitCost}
            onChange={(event) => {
              setLines((current) => {
                const next = current.map((item, row) =>
                  row === index ? { ...item, unitCost: event.target.value } : item,
                );
                sessionDraft.save({
                  purchaseOrderId: order.id,
                  supplierId,
                  locationId,
                  lines: next,
                  notes,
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
                  sessionDraft.save({
                    purchaseOrderId: order.id,
                    supplierId,
                    locationId,
                    lines: next,
                    notes,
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
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setLines((current) => {
            const next = [
              ...current,
              {
                productId: products[0]?.id ?? "",
                description: products[0]?.name ?? "Item",
                orderedQty: "1",
                unitCost: "0.00",
              },
            ];
            sessionDraft.save({
              purchaseOrderId: order.id,
              supplierId,
              locationId,
              lines: next,
              notes,
            });
            return next;
          });
        }}
      >
        Add draft line
      </Button>
      <TextField
        label="Draft order notes"
        value={notes}
        onChange={(event) => {
          setNotes(event.target.value);
          sessionDraft.save({
            purchaseOrderId: order.id,
            supplierId,
            locationId,
            lines,
            notes: event.target.value,
          });
        }}
      />
      <p>Estimated order total: {estimatedTotal.toFixed(2)}</p>
      <Button type="submit" disabled={mutation.isPending || !order.etag}>
        Save draft order
      </Button>
      {sessionDraft.dialog}
    </form>
  );
}
