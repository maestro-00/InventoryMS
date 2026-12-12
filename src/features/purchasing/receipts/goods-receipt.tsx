import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  fetchPurchaseOrderDetail,
  recordGoodsReceiptGuarded,
  type PurchaseOrderRecord,
} from "../api/purchasing-api";
import { BatchReceiptLines } from "./batch-lines";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";
import {
  clearMutationHandle,
  createMutationHandle,
  findMutationHandle,
  sendMutation,
  type MutationHandle,
} from "../../../shared/api/client/operation-recovery";

type LineDraft = {
  qtyReceived: string;
  qtyDamaged: string;
  batchNumber: string;
  manufactureDate: string;
  expiryDate: string;
};

function createDrafts(order: PurchaseOrderRecord): Record<string, LineDraft> {
  return Object.fromEntries(
    order.lines.map((line) => [
      line.id,
      {
        qtyReceived: String(
          Math.max(
            0,
            Number(line.orderedQty) -
              Number(line.receivedQty) -
              Number(line.damagedQty),
          ),
        ),
        qtyDamaged: "0",
        batchNumber: "",
        manufactureDate: "",
        expiryDate: "",
      },
    ]),
  );
}

export function GoodsReceiptForm({
  order,
  locationId,
  requireExpiry = true,
  onReceived,
}: {
  order: PurchaseOrderRecord;
  locationId: string;
  requireExpiry?: boolean;
  onReceived?: (
    receiptId: string,
    status: string,
    version: string,
    lines: Array<{
      purchaseOrderLineId: string;
      qtyReceived: number;
      qtyDamaged: number;
    }>,
  ) => void;
}) {
  const queryClient = useQueryClient();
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
    () => ({ formKind: "goodsReceipt" as const, recordId: order.id, locationId }),
    [order.id, locationId],
  );
  const formDraft = useSessionFormDraft({
    scope,
    identity,
    ...(order.etag ? { baseVersion: order.etag } : {}),
    ready: Boolean(
      session &&
      locationId &&
      (!session.locationScope.length || session.locationScope.includes(locationId)),
    ),
  });
  const restoredValues =
    formDraft.values?.purchaseOrderId === order.id &&
    formDraft.values.locationId === locationId &&
    Array.isArray(formDraft.values.lines)
      ? formDraft.values
      : null;
  const restoredLines = new Map<string, LineDraft>();
  const validLineIds = new Set(order.lines.map((line) => line.id));
  if (Array.isArray(restoredValues?.lines)) {
    for (const value of restoredValues.lines) {
      if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
      const line = value as Record<string, unknown>;
      if (
        typeof line.purchaseOrderLineId !== "string" ||
        !validLineIds.has(line.purchaseOrderLineId)
      )
        continue;
      restoredLines.set(line.purchaseOrderLineId, {
        qtyReceived: typeof line.qtyReceived === "string" ? line.qtyReceived : "0",
        qtyDamaged: typeof line.qtyDamaged === "string" ? line.qtyDamaged : "0",
        batchNumber: typeof line.batchNumber === "string" ? line.batchNumber : "",
        manufactureDate:
          typeof line.manufactureDate === "string" ? line.manufactureDate : "",
        expiryDate: typeof line.expiryDate === "string" ? line.expiryDate : "",
      });
    }
  }
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>(() => ({
    ...createDrafts(order),
    ...Object.fromEntries(restoredLines),
  }));
  const [notes, setNotes] = useState(
    typeof restoredValues?.notes === "string" ? restoredValues.notes : "",
  );
  const [staleOrder, setStaleOrder] = useState(false);
  const operationRef = useRef<MutationHandle | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: Parameters<typeof recordGoodsReceiptGuarded>[0]) => {
      const orderEtag = order.etag;
      if (!orderEtag || !session)
        throw new Error("Reload this purchase order before recording a receipt.");
      const operationScope = { tenantId: session.tenantId, userId: session.userId };
      const operationKind = "purchasing.receipt.v2";
      const handle =
        operationRef.current ??
        (await findMutationHandle({
          ...operationScope,
          operationKind,
          payload: input,
        }));
      if (!handle) {
        const latest = await fetchPurchaseOrderDetail(order.id);
        if (latest.etag !== orderEtag) {
          setStaleOrder(true);
          throw new Error("Purchase order changed after this form opened.");
        }
      }
      operationRef.current =
        handle ??
        (await createMutationHandle({
          ...operationScope,
          operationKind,
          payload: input,
        }));
      const result = await sendMutation(
        operationRef.current,
        input,
        (payload, identity) =>
          recordGoodsReceiptGuarded(payload, orderEtag, identity.idempotencyKey),
        operationScope,
      );
      return result;
    },
    onSuccess: async (response, input) => {
      if (operationRef.current) clearMutationHandle(operationRef.current);
      operationRef.current = null;
      formDraft.clear();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-levels"] }),
        queryClient.invalidateQueries({ queryKey: ["stock-movements"] }),
        queryClient.invalidateQueries({ queryKey: ["purchasing", "orders"] }),
        queryClient.invalidateQueries({ queryKey: ["purchasing", "order", order.id] }),
      ]);
      onReceived?.(
        response.result.id,
        response.result.purchaseOrderStatus,
        response.version,
        input.lines,
      );
    },
  });
  const problem = toProblem(mutation.error);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (order.lines.length === 0) return;
    mutation.mutate({
      purchaseOrderId: order.id,
      locationId,
      notes,
      lines: order.lines.map((line) => {
        const draft = drafts[line.id];
        return {
          purchaseOrderLineId: line.id,
          qtyReceived: Number(draft?.qtyReceived ?? 0),
          qtyDamaged: Number(draft?.qtyDamaged ?? 0),
          unitCost: Number(line.unitCost),
          ...(draft?.batchNumber ? { batchNumber: draft.batchNumber } : {}),
          ...(draft?.manufactureDate ? { manufacturedAt: draft.manufactureDate } : {}),
          ...(draft?.expiryDate ? { expiresAt: draft.expiryDate } : {}),
        };
      }),
    });
  }

  if (order.lines.length === 0) {
    return <p>Select an order with lines before receiving.</p>;
  }

  return (
    <form aria-label="Goods receipt" className="space-y-4" onSubmit={submit}>
      <h2>Receive goods</h2>
      {staleOrder ? (
        <p role="alert">
          This order changed. Reload it and review the remaining quantities before
          receiving.
        </p>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {formDraft.status === "restored" ? (
        <p role="status">
          Recovered your unsaved receipt quantities and batch details.
        </p>
      ) : null}
      {formDraft.status === "stale" ? (
        <div role="alert">
          <p>{formDraft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={formDraft.clear}>
            Discard stale receipt draft
          </Button>
        </div>
      ) : null}
      {order.lines.map((line) => {
        const draft = drafts[line.id] ?? {
          qtyReceived: "0",
          qtyDamaged: "0",
          batchNumber: "",
          manufactureDate: "",
          expiryDate: "",
        };
        const outstanding = Math.max(
          0,
          Number(line.orderedQty) - Number(line.receivedQty) - Number(line.damagedQty),
        );
        const update = (patch: Partial<LineDraft>) => {
          setDrafts((current) => {
            const next = { ...current, [line.id]: { ...draft, ...patch } };
            formDraft.save({
              purchaseOrderId: order.id,
              locationId,
              notes,
              lines: order.lines.map((item) => ({
                purchaseOrderLineId: item.id,
                ...next[item.id],
              })),
            });
            return next;
          });
        };
        return (
          <fieldset key={line.id} className="space-y-3 rounded-md border p-3">
            <legend>{line.description}</legend>
            <p>
              Ordered {line.orderedQty}; received {line.receivedQty}; damaged{" "}
              {line.damagedQty}; outstanding {outstanding}.
            </p>
            <TextField
              label={`Quantity received (saleable) — ${line.description}`}
              required
              inputMode="decimal"
              value={draft.qtyReceived}
              onChange={(event) => {
                update({ qtyReceived: event.target.value });
              }}
            />
            <TextField
              label={`Quantity damaged — ${line.description}`}
              required
              inputMode="decimal"
              value={draft.qtyDamaged}
              onChange={(event) => {
                update({ qtyDamaged: event.target.value });
              }}
            />
            <BatchReceiptLines
              requireExpiry={requireExpiry}
              batchNumber={draft.batchNumber}
              manufactureDate={draft.manufactureDate}
              expiryDate={draft.expiryDate}
              onBatchNumberChange={(batchNumber) => {
                update({ batchNumber });
              }}
              onManufactureDateChange={(manufactureDate) => {
                update({ manufactureDate });
              }}
              onExpiryDateChange={(expiryDate) => {
                update({ expiryDate });
              }}
              labelSuffix={line.description}
            />
          </fieldset>
        );
      })}
      <TextField
        label="Receipt notes"
        value={notes}
        onChange={(event) => {
          setNotes(event.target.value);
          formDraft.save({
            purchaseOrderId: order.id,
            locationId,
            notes: event.target.value,
            lines: order.lines.map((item) => ({
              purchaseOrderLineId: item.id,
              ...drafts[item.id],
            })),
          });
        }}
      />
      <Button type="submit" disabled={mutation.isPending || !order.etag}>
        Record receipt
      </Button>
      {!order.etag ? (
        <p role="status">
          Reload this purchase order to confirm its latest version before receiving.
        </p>
      ) : null}
      {mutation.data ? (
        <p>
          Receipt {mutation.data.result.receiptNumber} · order now{" "}
          {mutation.data.result.purchaseOrderStatus}
        </p>
      ) : null}
    </form>
  );
}
