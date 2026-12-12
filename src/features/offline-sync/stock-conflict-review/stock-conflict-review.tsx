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
  fetchSyncConflicts,
  resolveSyncConflict,
  type ConflictedSale,
} from "../api/sync-api";

export type { ConflictedSale };

export function StockConflictReview() {
  const session = useOptionalSession()?.session;
  const activeLocationId = session?.locationScope[0] ?? "";
  const queryClient = useQueryClient();
  const [review, setReview] = useState<{
    sale: ConflictedSale;
    resolution: "acceptAsIs" | "adjustWithReason";
    reason: string;
    adjustments: Array<{ productId: string; qtyDelta: number }>;
  } | null>(null);
  const query = useQuery({
    queryKey: ["offline", "conflicts"],
    queryFn: fetchSyncConflicts,
  });
  const draft = useSessionFormDraft({
    scope: {
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: activeLocationId,
    },
    identity: {
      formKind: "stockConflictResolution",
      recordId: "stock-conflict-review",
      locationId: activeLocationId,
    },
    ready: Boolean(session && activeLocationId && query.isSuccess),
  });
  const [reason, setReason] = useState(
    typeof draft.values?.reasonCode === "string" ? draft.values.reasonCode : "",
  );
  const [corrections, setCorrections] = useState<Record<string, string>>(() => {
    const values = draft.values?.adjustments;
    if (!values || typeof values !== "object") return {};
    return Object.fromEntries(
      Object.entries(values).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  });
  const resolve = useMutation({
    mutationFn: resolveSyncConflict,
    onSuccess: async () => {
      draft.clear();
      await queryClient.invalidateQueries({ queryKey: ["offline", "conflicts"] });
    },
  });

  const problem = toProblem(query.error ?? resolve.error);

  return (
    <section aria-label="Stock conflict review" className="space-y-4">
      <h2>Stock conflicts</h2>
      <p>
        Choose accept as-is or adjust with a reason. InventoryX remains authoritative.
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
                Reload conflicts and review again
              </Button>
            ) : problem.kind === "forbidden" ? (
              <p>
                Ask an administrator to restore manager access before resolving stock
                conflicts.
              </p>
            ) : undefined
          }
        />
      ) : null}
      <TextField
        label="Adjustment reason"
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          draft.save({
            conflictSaleId: "",
            reasonCode: event.target.value,
            adjustments: corrections,
          });
        }}
      />
      <ul className="space-y-3">
        {(query.data ?? []).map((sale) => (
          <li key={sale.id}>
            <article className="space-y-3 rounded-md border p-3">
              <h3>Sale {sale.clientSaleId}</h3>
              <p>Sale total: {formatGhanaMoney(String(sale.grandTotal))}</p>
              <p>
                Cause:{" "}
                {sale.blockerCodes.map(readableBlocker).join("; ") ||
                  "Inventory changed while the sale was syncing."}
              </p>
              <p>
                Impact: The sale is complete. InventoryX remains authoritative for
                stock; review stock differences before clearing this conflict.
              </p>
              <ul aria-label={`Sale lines for ${sale.clientSaleId}`}>
                {sale.lines.map((line) => (
                  <li
                    key={line.productId}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      {line.productName} · {line.qty} sold ·{" "}
                      {formatGhanaMoney(String(line.lineTotal))}
                    </span>
                    <TextField
                      label={`Quantity correction for ${line.productName}`}
                      type="number"
                      step="0.001"
                      value={corrections[`${sale.id}:${line.productId}`] ?? "0"}
                      onChange={(event) => {
                        const next = {
                          ...corrections,
                          [`${sale.id}:${line.productId}`]: event.target.value,
                        };
                        setCorrections(next);
                        draft.save({
                          conflictSaleId: sale.id,
                          reasonCode: reason,
                          adjustments: next,
                        });
                      }}
                    />
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                onClick={() => {
                  setReview({
                    sale,
                    resolution: "acceptAsIs",
                    reason: "Accepted as-is after review",
                    adjustments: [],
                  });
                }}
              >
                Review accept as-is
              </Button>
              <Button
                type="button"
                disabled={
                  reason.trim() === "" ||
                  !sale.lines.some(
                    (line) =>
                      Number(corrections[`${sale.id}:${line.productId}`] ?? 0) !== 0,
                  )
                }
                onClick={() => {
                  setReview({
                    sale,
                    resolution: "adjustWithReason",
                    reason: reason.trim(),
                    adjustments: sale.lines.flatMap((line) => {
                      const qtyDelta = Number(
                        corrections[`${sale.id}:${line.productId}`] ?? 0,
                      );
                      return qtyDelta === 0
                        ? []
                        : [{ productId: line.productId, qtyDelta }];
                    }),
                  });
                }}
              >
                Review adjustment
              </Button>
              {review?.sale.id === sale.id ? (
                <section
                  aria-label="Review stock conflict resolution"
                  className="rounded-md border p-3"
                >
                  <h4>Review stock conflict resolution</h4>
                  <p>
                    Sale {sale.clientSaleId} remains completed. This action only
                    resolves its stock conflict.
                  </p>
                  <p>
                    {review.resolution === "acceptAsIs"
                      ? "Keep the current stock ledger and record the manager decision."
                      : `Record ${review.adjustments.map((line) => `${String(line.qtyDelta)} for ${sale.lines.find((item) => item.productId === line.productId)?.productName ?? "item"}`).join(", ")} with reason: ${review.reason}.`}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      disabled={resolve.isPending}
                      onClick={() => {
                        resolve.mutate({
                          saleId: sale.id,
                          resolution: review.resolution,
                          ...(review.resolution === "adjustWithReason"
                            ? {
                                reasonCode: review.reason,
                                adjustments: review.adjustments,
                              }
                            : {}),
                          note: review.reason,
                        });
                      }}
                    >
                      {review.resolution === "acceptAsIs"
                        ? "Confirm accept as-is"
                        : "Confirm adjustment"}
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

function readableBlocker(code: string): string {
  if (/stock/i.test(code)) return "Stock changed while the offline sale was syncing.";
  if (/product/i.test(code))
    return "Product availability changed while the offline sale was syncing.";
  return code.replaceAll(/([a-z])([A-Z])/g, "$1 $2");
}
