import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  closePurchaseOrderShortGuarded,
  fetchPurchaseOrderDetail,
  type PurchaseOrderRecord,
} from "../api/purchasing-api";
import { requiresCloseShortReason } from "./purchase-order-state";
import { Button } from "../../../shared/ui/button";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";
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

export function CloseShortForm({
  order,
  onClosed,
}: {
  order: PurchaseOrderRecord;
  onClosed: (order: PurchaseOrderRecord) => void | Promise<void>;
}) {
  const session = sessionManager.getSnapshot();
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: order.deliverToLocationId,
    }),
    [session?.userId, session?.tenantId, order.deliverToLocationId],
  );
  const identity = useMemo(
    () => ({
      formKind: "closeRemaining" as const,
      recordId: order.id,
      locationId: order.deliverToLocationId,
    }),
    [order.id, order.deliverToLocationId],
  );
  const formDraft = useSessionFormDraft({
    scope,
    identity,
    ...(order.etag ? { baseVersion: order.etag } : {}),
    ready: Boolean(
      session &&
      order.deliverToLocationId &&
      (!session.locationScope.length ||
        session.locationScope.includes(order.deliverToLocationId)),
    ),
  });
  const [reason, setReason] = useState(
    typeof formDraft.values?.reason === "string" &&
      formDraft.values.purchaseOrderId === order.id
      ? formDraft.values.reason
      : "",
  );
  const operationRef = useRef<MutationHandle | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  const mutation = useMutation({
    mutationFn: async () => {
      const orderEtag = order.etag;
      if (!orderEtag || !session)
        throw new Error("Reload this purchase order before closing it short.");
      const operationScope = { tenantId: session.tenantId, userId: session.userId };
      const payload = { purchaseOrderId: order.id, reason };
      const operationKind = "purchasing.close-short.v2";
      const handle =
        operationRef.current ??
        (await findMutationHandle({ ...operationScope, operationKind, payload }));
      if (!handle) {
        const latest = await fetchPurchaseOrderDetail(order.id);
        if (latest.etag !== orderEtag || latest.status !== order.status)
          throw new Error(
            "This order changed. Reload it and review its current outstanding quantities before closing it short.",
          );
      }
      operationRef.current =
        handle ??
        (await createMutationHandle({ ...operationScope, operationKind, payload }));
      const response = await sendMutation(
        operationRef.current,
        payload,
        (input, identity) =>
          closePurchaseOrderShortGuarded(
            input.purchaseOrderId,
            input.reason,
            orderEtag,
            identity.idempotencyKey,
          ),
        operationScope,
      );
      return response.result;
    },
    onSuccess: async (saved) => {
      if (operationRef.current) clearMutationHandle(operationRef.current);
      operationRef.current = null;
      formDraft.clear();
      await onClosed(saved);
    },
  });
  const problem = toProblem(mutation.error);
  const outstandingLines = order.lines
    .map((line) => ({
      id: line.id,
      description: line.description,
      quantity: Math.max(
        0,
        Number(line.orderedQty) - Number(line.receivedQty) - Number(line.damagedQty),
      ),
    }))
    .filter((line) => line.quantity > 0);
  const outstandingTotal = outstandingLines.reduce(
    (total, line) => total + line.quantity,
    0,
  );
  if (!requiresCloseShortReason(order.status)) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim()) return;
    confirm({
      title: "Close this order short?",
      description: `Close ${String(outstandingTotal)} outstanding unit(s) across ${String(outstandingLines.length)} line(s). They will not be received.`,
      actionLabel: "Close short",
      onConfirm: () => {
        mutation.mutate();
      },
    });
  }

  return (
    <form aria-label="Close short" className="space-y-3" onSubmit={submit}>
      <h3>Close short</h3>
      <p>A reason is required when outstanding quantity will not arrive.</p>
      {formDraft.status === "restored" ? (
        <p role="status">Recovered your close-short reason for this order.</p>
      ) : null}
      {formDraft.status === "stale" ? (
        <div role="alert">
          <p>{formDraft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={formDraft.clear}>
            Discard stale close-short draft
          </Button>
        </div>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      <fieldset className="space-y-2 rounded-md border p-3">
        <legend>Review quantities that will remain unreceived</legend>
        <ul>
          {outstandingLines.map((line) => (
            <li key={line.id}>
              {line.description}: {line.quantity}
            </li>
          ))}
        </ul>
        <p>Total remaining: {outstandingTotal}</p>
      </fieldset>
      <TextField
        label="Close-short reason"
        required
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          formDraft.save({
            purchaseOrderId: order.id,
            reason: event.target.value,
            lineIds: order.lines.map((line) => line.id),
          });
        }}
      />
      <Button
        type="submit"
        disabled={mutation.isPending || !reason.trim() || !order.etag}
      >
        Close short
      </Button>
      {!order.etag ? (
        <p role="status">
          Reload this purchase order to confirm its latest version before closing it
          short.
        </p>
      ) : null}
      {dialog}
      {formDraft.dialog}
    </form>
  );
}
