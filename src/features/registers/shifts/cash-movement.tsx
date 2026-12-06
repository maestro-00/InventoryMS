import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import Decimal from "decimal.js";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { fetchZReport, recordCashMovement, zReportQueryKey } from "./shifts-api";

interface CashMovementValues {
  direction: "CashIn" | "CashOut";
  reason: "PettyCash" | "Banking" | "ChangeOrder" | "Other";
  amount: string;
  note: string;
}

export function CashMovementForm({
  shiftId,
  locationId: recordLocationId,
}: {
  shiftId: string;
  locationId?: string;
}) {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const locationId =
    recordLocationId || session?.locationScope.find((id) => id !== "*") || "";
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const identity = useMemo(
    () => ({ formKind: "cashMovement" as const, recordId: shiftId, locationId }),
    [shiftId, locationId],
  );
  const draft = useSessionFormDraft({
    scope,
    identity,
    ready: Boolean(
      session &&
      shiftId &&
      locationId &&
      (!session.locationScope.length ||
        session.locationScope.includes("*") ||
        session.locationScope.includes(locationId)),
    ),
  });
  const report = useQuery({
    queryKey: zReportQueryKey(shiftId),
    queryFn: () => fetchZReport(shiftId),
  });
  const movementScope = JSON.stringify([
    session?.userId,
    session?.tenantId,
    locationId,
    shiftId,
  ]);
  const [movementEdit, setMovementEdit] = useState<{
    scope: string;
    values: CashMovementValues;
  } | null>(null);
  const saved = draft.values?.shiftId === shiftId ? draft.values : null;
  const restored: CashMovementValues = {
    direction: saved?.direction === "CashIn" ? "CashIn" : "CashOut",
    reason:
      saved?.reason === "Banking" ||
      saved?.reason === "ChangeOrder" ||
      saved?.reason === "Other"
        ? saved.reason
        : "PettyCash",
    amount: typeof saved?.amount === "string" ? saved.amount : "0.00",
    note: typeof saved?.note === "string" ? saved.note : "",
  };
  const values = movementEdit?.scope === movementScope ? movementEdit.values : restored;
  const { direction, reason, amount, note } = values;
  function editMovement(patch: Partial<CashMovementValues>) {
    setMovementEdit({ scope: movementScope, values: { ...values, ...patch } });
  }

  const mutation = useMutation({
    mutationFn: recordCashMovement,
    onSuccess: () => {
      draft.clear();
      void queryClient.invalidateQueries({ queryKey: zReportQueryKey(shiftId) });
    },
  });
  const problem = toProblem(mutation.error);
  const projectedExpectedCash =
    report.data && Number.isFinite(Number(amount)) && Number(amount) > 0
      ? new Decimal(report.data.expectedCash)
          .plus(direction === "CashIn" ? amount : new Decimal(amount).negated())
          .toFixed(2)
      : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate({ shiftId, direction, reason, amount, note });
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate aria-label="Cash movement">
      <h2>Cash in / cash out</h2>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved cash movement.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard saved cash movement
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      <p>
        Cash in increases the drawer; cash out removes cash. Enter a positive amount and
        choose the reason so expected cash can be reconciled.
      </p>
      <SelectField
        label="Direction"
        value={direction}
        options={[
          { value: "CashIn", label: "Cash in" },
          { value: "CashOut", label: "Cash out" },
        ]}
        onChange={(event) => {
          const value = event.target.value as "CashIn" | "CashOut";
          editMovement({ direction: value });
          draft.save({ shiftId, direction: value, reason, amount, note });
        }}
      />
      <SelectField
        label="Reason"
        value={reason}
        options={[
          { value: "PettyCash", label: "Petty cash" },
          { value: "Banking", label: "Banking" },
          { value: "ChangeOrder", label: "Change order" },
          { value: "Other", label: "Other" },
        ]}
        onChange={(event) => {
          const value = event.target.value as typeof reason;
          editMovement({ reason: value });
          draft.save({ shiftId, direction, reason: value, amount, note });
        }}
      />
      <TextField
        label="Amount"
        required
        inputMode="decimal"
        hint={
          projectedExpectedCash !== null
            ? `Expected cash after this movement: GH₵${projectedExpectedCash}.`
            : "Expected cash is unavailable; InventoryX will calculate it when the shift closes."
        }
        error={
          amount.trim() !== "" && Number(amount) <= 0
            ? "Enter an amount greater than zero."
            : undefined
        }
        value={amount}
        onChange={(event) => {
          editMovement({ amount: event.target.value });
          draft.save({ shiftId, direction, amount: event.target.value, reason, note });
        }}
      />
      <TextField
        label="Note"
        value={note}
        onChange={(event) => {
          editMovement({ note: event.target.value });
          draft.save({ shiftId, direction, amount, reason, note: event.target.value });
        }}
      />
      <Button
        type="submit"
        disabled={
          mutation.isPending || !Number.isFinite(Number(amount)) || Number(amount) <= 0
        }
      >
        {mutation.isPending
          ? "Recording movement…"
          : direction === "CashIn"
            ? "Record cash in"
            : "Record cash out"}
      </Button>
      {mutation.isSuccess ? (
        <p role="status">
          Cash {direction === "CashIn" ? "in" : "out"} of GH₵
          {new Decimal(mutation.data.amount).toFixed(2)} recorded for{" "}
          {reason.toLowerCase()}.
        </p>
      ) : null}
    </form>
  );
}
