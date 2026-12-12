import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { setPosPreparedShiftActive } from "../../pos/pos-location-guard-store";
import { ProblemError } from "../../../shared/api/errors/problem-error";
import { lockRegisterAuth } from "../../../shared/auth/register-auth-store";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import {
  getPendingSaleCount,
  subscribePendingSaleCount,
} from "../../offline-sync/pending-sale-count-store";
import { Button } from "../../../shared/ui/button";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import {
  closeShift,
  fetchZReport,
  type CloseShiftInput,
  zReportQueryKey,
  type CloseShiftResult,
} from "./shifts-api";

export type { CloseShiftResult };

export function CloseShiftForm({
  shiftId,
  locationId: recordLocationId,
  onClosed,
}: {
  shiftId: string;
  locationId?: string;
  onClosed?: (result: CloseShiftResult) => void;
}) {
  const queryClient = useQueryClient();
  const [countEdit, setCountEdit] = useState<{ scope: string; value: string } | null>(
    null,
  );
  const [attempted, setAttempted] = useState(false);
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
    () => ({ formKind: "shiftClosing" as const, recordId: shiftId, locationId }),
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
  const pendingSaleCount = useSyncExternalStore(
    subscribePendingSaleCount,
    getPendingSaleCount,
    getPendingSaleCount,
  );
  const { confirm, dialog } = useConfirmDialog();
  const report = useQuery({
    queryKey: zReportQueryKey(shiftId),
    queryFn: () => fetchZReport(shiftId),
    refetchInterval: 30_000,
  });
  const countScope = JSON.stringify([
    session?.userId,
    session?.tenantId,
    locationId,
    shiftId,
  ]);
  const restoredCount =
    draft.values?.shiftId === shiftId && typeof draft.values.countedCash === "string"
      ? draft.values.countedCash
      : "";
  const closingCounted =
    countEdit?.scope === countScope ? countEdit.value : restoredCount;
  const validCount = /^\d+(?:\.\d{1,2})?$/.test(closingCounted);
  const projectedVariance =
    validCount && report.data
      ? new Decimal(closingCounted).minus(report.data.expectedCash).toFixed(2)
      : null;
  const mutation = useMutation({
    mutationFn: async (input: CloseShiftInput) => {
      const currentReport = await fetchZReport(shiftId);
      if (report.data && currentReport.expectedCash !== report.data.expectedCash) {
        await report.refetch();
        throw new ProblemError({
          kind: "stale",
          status: 409,
          title: "Expected cash changed",
          detail:
            "Expected cash changed while this count was open. Review the refreshed Z report and enter the count again.",
          fieldErrors: {},
          extensions: {},
        });
      }
      return closeShift(input);
    },
    onSuccess: async (result) => {
      draft.clear();
      setCountEdit(null);
      await lockRegisterAuth({ persistPartition: true });
      setPosPreparedShiftActive(false);
      await queryClient.invalidateQueries({ queryKey: zReportQueryKey(shiftId) });
      onClosed?.(result);
    },
  });
  const problem = toProblem(mutation.error);

  function submit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (!validCount) return;
    const count = closingCounted;
    confirm({
      title: "Close shift?",
      description: `Confirm closing count ${formatGhanaMoney(count)}? InventoryX will calculate the final variance.`,
      actionLabel: "Close shift",
      onConfirm: () => {
        mutation.mutate({ shiftId, closingCounted: count });
      },
    });
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate aria-label="Close shift">
      <h2>Close shift</h2>
      <p>
        Count the drawer and review the projected variance before closing. InventoryX
        recalculates the final amount. If the variance reaches your business threshold,
        the closed shift is flagged for manager review.
      </p>
      {pendingSaleCount > 0 ? (
        <p role="status">
          {pendingSaleCount} unsynced sale(s) remain on this device. Synchronize them
          before closing so the final report reflects all sales; InventoryX still
          decides whether closing is allowed.
        </p>
      ) : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved closing count.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard saved closing count
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {mutation.isSuccess ? (
        <p role="status" className="rounded-md border border-accent/40 p-3 text-sm">
          Shift closed ({mutation.data.status}).
        </p>
      ) : null}
      <TextField
        label="Closing counted cash"
        required
        inputMode="decimal"
        value={closingCounted}
        error={
          attempted && !validCount
            ? "Enter a counted cash amount of zero or more."
            : undefined
        }
        onChange={(event) => {
          setCountEdit({ scope: countScope, value: event.target.value });
          draft.save({ shiftId, countedCash: event.target.value });
          setAttempted(false);
        }}
      />
      {report.isPending ? <p>Loading expected cash…</p> : null}
      {report.isError ? (
        <p role="alert">
          Expected cash is unavailable. InventoryX will calculate it when the shift
          closes.
        </p>
      ) : null}
      {report.data ? (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 rounded-lg border p-4 text-sm [&_dd]:text-right">
          <dt>Cash tendered</dt>
          <dd>{formatGhanaMoney(report.data.cashTendered)}</dd>
          <dt>Expected cash</dt>
          <dd>{formatGhanaMoney(report.data.expectedCash)}</dd>
          {projectedVariance !== null ? (
            <>
              <dt>Projected variance</dt>
              <dd>{formatGhanaMoney(projectedVariance)}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
      <Button type="submit" disabled={mutation.isPending || mutation.isSuccess}>
        {mutation.isPending ? "Closing…" : "Close with count"}
      </Button>
      {dialog}
    </form>
  );
}
