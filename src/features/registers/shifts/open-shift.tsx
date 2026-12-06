import { useMutation } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { isProblemError } from "../../../shared/api/errors/problem-error";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import {
  fetchRegisterShifts,
  openShift,
  openShiftInputSchema,
  type RegisterRecord,
  type ShiftRecord,
} from "../registers/api/registers-api";

export function OpenShift({
  registers,
  onOpened,
}: {
  registers: RegisterRecord[];
  onOpened: (shift: ShiftRecord) => void;
}) {
  const [registerId, setRegisterId] = useState(registers[0]?.id ?? "");
  const [floatEdit, setFloatEdit] = useState<{ scope: string; value: string } | null>(
    null,
  );
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const [conflictShift, setConflictShift] = useState<ShiftRecord | null>(null);
  const { session } = useSession();
  const selectedRegister = registers.find((register) => register.id === registerId);
  const locationId = selectedRegister?.locationId ?? "";
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const draftIdentity = useMemo(
    () => ({ formKind: "shiftOpening" as const, recordId: registerId, locationId }),
    [registerId, locationId],
  );
  const draft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ready: Boolean(
      session &&
      selectedRegister &&
      selectedRegister.isActive &&
      locationId &&
      (!session.locationScope.length ||
        session.locationScope.includes("*") ||
        session.locationScope.includes(locationId)),
    ),
  });

  const floatScope = JSON.stringify([
    session?.userId,
    session?.tenantId,
    locationId,
    registerId,
  ]);
  const restoredFloat =
    draft.values?.registerId === registerId &&
    typeof draft.values.floatAmount === "string"
      ? draft.values.floatAmount
      : "0.00";
  const openingFloat =
    floatEdit?.scope === floatScope ? floatEdit.value : restoredFloat;

  const mutation = useMutation({
    mutationFn: openShift,
    onSuccess: (shift) => {
      draft.clear();
      setFloatEdit(null);
      setConflictShift(null);
      onOpened(shift);
    },
    onError: async (error, variables) => {
      if (!isProblemError(error) || error.problem.status !== 409) {
        setConflictShift(null);
        return;
      }
      try {
        const open = await fetchRegisterShifts(variables.registerId, "Open");
        setConflictShift(open[0] ?? null);
      } catch {
        setConflictShift(null);
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const parsed = openShiftInputSchema.safeParse({ registerId, openingFloat });
    if (!parsed.success) {
      setClientErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setClientErrors([]);
    setConflictShift(null);
    mutation.mutate(parsed.data);
  }

  const problem = toProblem(mutation.error);

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <p>Open a shift before selling so every sale lands on a till session.</p>
      {clientErrors.length > 0 ? (
        <ProblemSummary
          key={clientErrors.join("|")}
          messages={clientErrors}
          title="Check the shift details"
        />
      ) : null}
      {problem && !conflictShift ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved shift opening.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard saved shift opening
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      {conflictShift ? (
        <div
          className="flex flex-col gap-3 rounded-md border border-destructive/40 p-3"
          role="alert"
        >
          <p>A shift is already open on this register.</p>
          <Button
            type="button"
            onClick={() => {
              onOpened(conflictShift);
            }}
          >
            Resume existing shift
          </Button>
        </div>
      ) : null}

      <SelectField
        label="Register"
        required
        options={registers.map((register) => ({
          value: register.id,
          label: register.name,
        }))}
        value={registerId}
        onChange={(event) => {
          setRegisterId(event.target.value);
          setConflictShift(null);
        }}
      />
      <TextField
        label="Opening float"
        required
        inputMode="decimal"
        hint="Cash in the drawer at the start of the shift."
        value={openingFloat}
        onChange={(event) => {
          setFloatEdit({ scope: floatScope, value: event.target.value });
          draft.save({ registerId, floatAmount: event.target.value });
        }}
      />
      <Button
        type="submit"
        disabled={mutation.isPending}
        aria-busy={mutation.isPending}
      >
        Open shift
      </Button>
    </form>
  );
}
