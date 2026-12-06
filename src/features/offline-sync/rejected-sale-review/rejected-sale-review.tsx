import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { useOptionalSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import {
  fetchRejectedOfflineSales,
  resolveRejectedOfflineSale,
  type RejectedOfflineSale,
} from "../api/sync-api";

export type { RejectedOfflineSale };

export function RejectedSaleReview({ canManage }: { canManage: boolean }) {
  const session = useOptionalSession()?.session;
  const activeLocationId = session?.locationScope[0] ?? "";
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [linkedIds, setLinkedIds] = useState<Record<string, string>>({});
  const [review, setReview] = useState<{
    sale: RejectedOfflineSale;
    resolution: "retryRelease" | "reconcileLinked";
    note: string;
    linkedId?: string;
  } | null>(null);
  const query = useQuery({
    queryKey: ["offline", "rejected"],
    queryFn: fetchRejectedOfflineSales,
    enabled: canManage,
  });
  const draft = useSessionFormDraft({
    scope: {
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: activeLocationId,
    },
    identity: {
      formKind: "offlineResolution",
      recordId: "rejected-sale-review",
      locationId: activeLocationId,
    },
    ready: Boolean(session && activeLocationId && query.isSuccess),
  });
  const restoredSaleId =
    typeof draft.values?.rejectedSaleId === "string" ? draft.values.rejectedSaleId : "";
  const restoredNote =
    typeof draft.values?.resolutionNote === "string" ? draft.values.resolutionNote : "";
  const restoredLinkedId =
    typeof draft.values?.linkedReconciliationSaleId === "string"
      ? draft.values.linkedReconciliationSaleId
      : "";
  const noteFor = (saleId: string) =>
    notes[saleId] ?? (saleId === restoredSaleId ? restoredNote : "");
  const linkedIdFor = (saleId: string) =>
    linkedIds[saleId] ?? (saleId === restoredSaleId ? restoredLinkedId : "");

  const resolve = useMutation({
    mutationFn: resolveRejectedOfflineSale,
    onSuccess: async () => {
      draft.clear();
      await queryClient.invalidateQueries({ queryKey: ["offline", "rejected"] });
    },
  });

  if (!canManage) {
    return <p>Only a manager can review rejected offline sales.</p>;
  }

  const problem = toProblem(query.error ?? resolve.error);

  return (
    <section aria-label="Rejected offline sales" className="space-y-4">
      <h2>Rejected offline sales</h2>
      <p>
        Original payloads stay immutable. Release for retry or link a reconciliation
        sale.
      </p>
      {problem ? (
        <ProblemSummary
          problem={problem}
          action={
            problem.kind === "unauthenticated" ? (
              <Link to="/login">Sign in again</Link>
            ) : problem.kind === "stale" || problem.kind === "notFound" ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void query.refetch()}
              >
                Reload rejected sales
              </Button>
            ) : problem.kind === "forbidden" ? (
              <p>
                Ask an administrator to restore manager access before reviewing these
                records.
              </p>
            ) : undefined
          }
        />
      ) : null}
      {query.isLoading ? <p>Loading rejected sales…</p> : null}
      <ul className="space-y-3">
        {(query.data ?? []).map((sale) => (
          <li key={sale.id}>
            <article className="space-y-2">
              <h3>Offline sale {sale.clientSaleId}</h3>
              <p>
                Original amount:{" "}
                {sale.originalAmount == null
                  ? "Unavailable"
                  : formatGhanaMoney(String(sale.originalAmount))}
              </p>
              <p>Cause: {sale.cause}</p>
              <p>Impact: {sale.impact}</p>
              {sale.traceId ? <p>Support ref: {sale.traceId}</p> : null}
              <TextField
                label={`Resolution note for ${sale.clientSaleId}`}
                value={noteFor(sale.id)}
                onChange={(event) => {
                  const value = event.target.value;
                  setNotes((current) => ({ ...current, [sale.id]: value }));
                  draft.save({
                    rejectedSaleId: sale.id,
                    resolutionNote: value,
                    linkedReconciliationSaleId: linkedIdFor(sale.id),
                  });
                }}
                hint="Explain what was checked before retry or reconciliation."
              />
              <div className="flex flex-wrap gap-2">
                {sale.allowedActions.includes("retryRelease") ? (
                  <Button
                    type="button"
                    disabled={!noteFor(sale.id).trim()}
                    onClick={() => {
                      setReview({
                        sale,
                        resolution: "retryRelease",
                        note: noteFor(sale.id).trim(),
                      });
                    }}
                  >
                    Review release for retry
                  </Button>
                ) : null}
                {sale.allowedActions.includes("reconcileLinked") ? (
                  <>
                    <TextField
                      label={`Reconciliation sale ID for ${sale.clientSaleId}`}
                      value={linkedIdFor(sale.id)}
                      onChange={(event) => {
                        const value = event.target.value;
                        setLinkedIds((current) => ({ ...current, [sale.id]: value }));
                        draft.save({
                          rejectedSaleId: sale.id,
                          resolutionNote: noteFor(sale.id),
                          linkedReconciliationSaleId: value,
                        });
                      }}
                    />
                    <Button
                      type="button"
                      disabled={
                        !noteFor(sale.id).trim() ||
                        !/^[0-9a-f-]{36}$/i.test(linkedIdFor(sale.id))
                      }
                      onClick={() => {
                        setReview({
                          sale,
                          resolution: "reconcileLinked",
                          note: noteFor(sale.id).trim(),
                          linkedId: linkedIdFor(sale.id),
                        });
                      }}
                    >
                      Review reconciliation link
                    </Button>
                  </>
                ) : null}
              </div>
              {review?.sale.id === sale.id ? (
                <section
                  aria-label="Review offline sale resolution"
                  className="rounded-md border p-3"
                >
                  <h4>Review resolution</h4>
                  <p>
                    Offline sale {sale.clientSaleId} will keep its original device
                    identity and payload.
                  </p>
                  <p>
                    {review.resolution === "retryRelease"
                      ? "The same sale identity will be released for retry."
                      : `This sale will link to reconciliation ${review.linkedId ?? ""}.`}
                  </p>
                  <p>Note: {review.note}</p>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      disabled={resolve.isPending}
                      onClick={() => {
                        resolve.mutate({
                          rejectedSaleId: sale.id,
                          resolution: review.resolution,
                          ...(review.linkedId
                            ? { linkedReconciliationSaleId: review.linkedId }
                            : {}),
                          note: review.note,
                        });
                      }}
                    >
                      {review.resolution === "retryRelease"
                        ? "Confirm release for retry"
                        : "Confirm reconciliation link"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setReview(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </section>
              ) : null}
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
