import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import {
  allocateLandedCostsGuarded,
  fetchGoodsReceiptDetail,
} from "../api/purchasing-api";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import {
  clearMutationHandle,
  createMutationHandle,
  findMutationHandle,
  sendMutation,
  type MutationHandle,
} from "../../../shared/api/client/operation-recovery";

export function LandedCostForm({
  goodsReceiptId,
  locationId: recordLocationId,
}: {
  goodsReceiptId: string;
  locationId?: string;
}) {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const activeLocationId = useActiveLocationId();
  const locationId =
    recordLocationId || activeLocationId || session?.locationScope[0] || "";
  const receipt = useQuery({
    queryKey: ["purchasing", "receipt-for-costs", goodsReceiptId],
    queryFn: () => fetchGoodsReceiptDetail(goodsReceiptId),
    enabled: Boolean(goodsReceiptId),
  });
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const identity = useMemo(
    () => ({ formKind: "landedCosts" as const, recordId: goodsReceiptId, locationId }),
    [goodsReceiptId, locationId],
  );
  const draft = useSessionFormDraft({
    scope,
    identity,
    ...(receipt.data?.etag ? { baseVersion: receipt.data.etag } : {}),
    ready: Boolean(session && goodsReceiptId && locationId && receipt.isSuccess),
  });
  const restoredValues =
    (draft.status === "restored" || draft.status === "saved") &&
    draft.values?.goodsReceiptId === goodsReceiptId
      ? draft.values
      : null;
  const restoredCostType =
    restoredValues?.costType === "Freight" ||
    restoredValues?.costType === "Duty" ||
    restoredValues?.costType === "Clearing" ||
    restoredValues?.costType === "Insurance"
      ? restoredValues.costType
      : null;
  const restoredAmount =
    typeof restoredValues?.amount === "string" ||
    typeof restoredValues?.amount === "number"
      ? restoredValues.amount
      : null;
  const restoredNotes =
    typeof restoredValues?.notes === "string" ? restoredValues.notes : null;
  const [costType, setCostType] = useState<
    "Freight" | "Duty" | "Clearing" | "Insurance"
  >(restoredCostType ?? "Freight");
  const [totalAmount, setTotalAmount] = useState(String(restoredAmount ?? "50.00"));
  const [notes, setNotes] = useState(restoredNotes ?? "");
  const [edited, setEdited] = useState({
    costType: false,
    totalAmount: false,
    notes: false,
  });
  const visibleCostType =
    !edited.costType && restoredCostType ? restoredCostType : costType;
  const visibleTotalAmount =
    !edited.totalAmount && restoredAmount !== null
      ? String(restoredAmount)
      : totalAmount;
  const visibleNotes = !edited.notes && restoredNotes !== null ? restoredNotes : notes;
  const [staleReceipt, setStaleReceipt] = useState(false);
  const operationRef = useRef<MutationHandle | null>(null);
  const mutation = useMutation({
    mutationFn: async (input: {
      goodsReceiptId: string;
      costType: "Freight" | "Duty" | "Clearing" | "Insurance";
      totalAmount: number;
      notes?: string;
    }) => {
      if (!session || !receipt.data)
        throw new Error("Reload the goods receipt before allocating costs.");
      const operationScope = { tenantId: session.tenantId, userId: session.userId };
      const payload = {
        ...input,
        costType: input.costType,
        receiptId: input.goodsReceiptId,
      };
      const operationKind = "purchasing.landed-cost.v2";
      const handle =
        operationRef.current ??
        (await findMutationHandle({ ...operationScope, operationKind, payload }));
      if (!handle) {
        const latest = await fetchGoodsReceiptDetail(goodsReceiptId);
        if (latest.etag !== receipt.data.etag) {
          setStaleReceipt(true);
          throw new Error("Goods receipt changed after this form opened.");
        }
      }
      operationRef.current =
        handle ??
        (await createMutationHandle({ ...operationScope, operationKind, payload }));
      const saved = await sendMutation(
        operationRef.current,
        payload,
        (request, operation) =>
          allocateLandedCostsGuarded(
            {
              goodsReceiptId: request.goodsReceiptId,
              costType: request.costType,
              totalAmount: request.totalAmount,
              ...(request.notes !== undefined ? { notes: request.notes } : {}),
            },
            receipt.data.etag,
            operation.idempotencyKey,
          ),
        operationScope,
      );
      return saved.result;
    },
    onSuccess: async () => {
      if (operationRef.current) clearMutationHandle(operationRef.current);
      operationRef.current = null;
      draft.clear();
      await queryClient.invalidateQueries({
        queryKey: ["purchasing", "receipt-for-costs", goodsReceiptId],
      });
    },
  });
  const problem = toProblem(mutation.error);

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate({
      goodsReceiptId,
      costType: visibleCostType,
      totalAmount: Number(visibleTotalAmount),
      notes: visibleNotes,
    });
  }

  return (
    <form aria-label="Landed costs" className="space-y-3" onSubmit={submit}>
      <h2>Allocate landed costs</h2>
      {staleReceipt ? (
        <p role="alert">
          This goods receipt changed. Reload it and review each allocation against its
          current quantity and cost.
        </p>
      ) : null}
      <p>Freight, duty, clearing, and insurance allocate into true unit cost.</p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {receipt.isPending ? (
        <p role="status">Loading the saved receipt lines and current version…</p>
      ) : null}
      {receipt.error ? <ProblemSummary problem={toProblem(receipt.error)} /> : null}
      {draft.status === "restored" ? (
        <p role="status">
          Recovered the cost type, amount, and notes for this receipt.
        </p>
      ) : null}
      {draft.staleValues ? (
        <p role="alert">
          This landed-cost draft needs review against the current receipt.{" "}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              draft.clear();
            }}
          >
            Discard saved allocation
          </Button>
        </p>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      <SelectField
        label="Cost type"
        value={visibleCostType}
        options={[
          { value: "Freight", label: "Freight" },
          { value: "Duty", label: "Duty" },
          { value: "Clearing", label: "Clearing" },
          { value: "Insurance", label: "Insurance" },
        ]}
        onChange={(event) => {
          const nextCostType = event.target.value as
            "Freight" | "Duty" | "Clearing" | "Insurance";
          setCostType(nextCostType);
          setEdited((current) => ({ ...current, costType: true }));
          draft.save({
            goodsReceiptId,
            costType: nextCostType,
            amount: visibleTotalAmount,
            notes: visibleNotes,
          });
        }}
      />
      <TextField
        label="Total amount"
        required
        inputMode="decimal"
        value={visibleTotalAmount}
        onChange={(event) => {
          setTotalAmount(event.target.value);
          setEdited((current) => ({ ...current, totalAmount: true }));
          draft.save({
            goodsReceiptId,
            costType: visibleCostType,
            amount: event.target.value,
            notes: visibleNotes,
          });
        }}
      />
      <TextField
        label="Allocation notes"
        value={visibleNotes}
        onChange={(event) => {
          setNotes(event.target.value);
          setEdited((current) => ({ ...current, notes: true }));
          draft.save({
            goodsReceiptId,
            costType: visibleCostType,
            amount: visibleTotalAmount,
            notes: event.target.value,
          });
        }}
      />
      <fieldset className="space-y-2 rounded border p-3">
        <legend>Review value-weighted allocation</legend>
        <ul>
          {(receipt.data?.lines ?? []).map((line, index) => {
            const lines = receipt.data?.lines ?? [];
            const totalValue = lines.reduce(
              (sum, item) => sum + Number(item.acceptedQty) * Number(item.unitCost),
              0,
            );
            const remaining =
              Number(totalAmount) -
              lines
                .slice(0, index)
                .reduce(
                  (sum, item) =>
                    sum +
                    Math.round(
                      Number(totalAmount) *
                        ((Number(item.acceptedQty) * Number(item.unitCost)) /
                          totalValue) *
                        10000,
                    ) /
                      10000,
                  0,
                );
            const allocated =
              index === lines.length - 1
                ? remaining
                : totalValue > 0
                  ? Math.round(
                      Number(totalAmount) *
                        ((Number(line.acceptedQty) * Number(line.unitCost)) /
                          totalValue) *
                        10000,
                    ) / 10000
                  : 0;
            const addedUnitCost =
              Number(line.acceptedQty) > 0 ? allocated / Number(line.acceptedQty) : 0;
            return (
              <li key={line.id}>
                {line.productName}: accepted {line.acceptedQty}, current unit cost{" "}
                {line.unitCost}, allocated {allocated.toFixed(4)}, new unit cost{" "}
                {(Number(line.unitCost) + addedUnitCost).toFixed(4)}
              </li>
            );
          })}
        </ul>
        <p>
          Allocation method: each receipt line receives a share based on accepted stock
          value.
        </p>
      </fieldset>
      <Button
        type="submit"
        disabled={
          mutation.isPending || !receipt.data || Number(visibleTotalAmount) <= 0
        }
      >
        Allocate
      </Button>
      {mutation.data?.lines.map((line) => (
        <p key={line.goodsReceiptLineId}>
          Product {line.productId}: new true cost {line.newUnitCost} (allocated{" "}
          {line.allocatedAmount})
        </p>
      ))}
    </form>
  );
}
