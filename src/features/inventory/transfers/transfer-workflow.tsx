import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import { useLocations } from "../locations/api/location-queries";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import {
  cancelTransfer,
  createTransfer,
  dispatchTransfer,
  fetchTransfer,
  fetchTransferReceipts,
  fetchTransfers,
  receiveTransfer,
  type TransferRecord,
} from "./api/transfers-api";

type DraftLine = {
  productId: string;
  quantity: string;
  variantId?: string;
  batchId?: string;
};
type ReceiptDraftLine = {
  lineId: string;
  quantityReceived: string;
  discrepancyReason: string;
};

function recordArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function TransferWorkflow({
  initialTransferId,
}: { initialTransferId?: string } = {}) {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const locations = useLocations();
  const products = useQuery({
    queryKey: ["products-for-transfer"],
    queryFn: () => fetchProducts({ pageSize: 100 }),
  });
  const activeLocationId = useActiveLocationId();
  const [fromLocationOverride, setFromLocationOverride] = useState<string | null>(null);
  const fromLocationId = fromLocationOverride ?? activeLocationId;
  const [toLocationId, setToLocationId] = useState("");
  const [draftLines, setDraftLines] = useState<DraftLine[]>([
    { productId: "", quantity: "1" },
  ]);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialTransferId ?? null,
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [receiptPage, setReceiptPage] = useState(1);
  const [receiptLines, setReceiptLines] = useState<Record<string, ReceiptDraftLine>>(
    {},
  );
  const [isFinal, setIsFinal] = useState(false);
  const [discrepancyReason, setDiscrepancyReason] = useState("");

  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: fromLocationId,
    }),
    [session?.userId, session?.tenantId, fromLocationId],
  );
  const transferDraft = useSessionFormDraft({
    scope: draftScope,
    identity: {
      formKind: "transferDraft",
      recordId: "new",
      locationId: fromLocationId,
    },
    ready: Boolean(session && fromLocationId),
  });
  const list = useQuery({
    queryKey: ["transfers", statusFilter, page],
    queryFn: () =>
      fetchTransfers({
        page,
        pageSize: 50,
        ...(statusFilter ? { status: statusFilter } : {}),
      }),
  });
  const detail = useQuery({
    queryKey: ["transfer-detail", selectedId],
    queryFn: selectedId ? () => fetchTransfer(selectedId) : skipToken,
    enabled: Boolean(selectedId),
  });
  const active: TransferRecord | undefined = detail.data;
  const activeDraftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: active?.fromLocationId ?? fromLocationId,
    }),
    [session?.userId, session?.tenantId, active?.fromLocationId, fromLocationId],
  );
  const receiptDraft = useSessionFormDraft({
    scope: activeDraftScope,
    identity: {
      formKind: "transferReceiving",
      recordId: selectedId ?? "none",
      locationId: activeDraftScope.locationId,
    },
    ...(active ? { baseVersion: active.version } : {}),
    ready: Boolean(session && active),
  });
  const receipts = useQuery({
    queryKey: ["transfer-receipts", selectedId, receiptPage],
    queryFn: selectedId
      ? () => fetchTransferReceipts(selectedId, { page: receiptPage, pageSize: 50 })
      : skipToken,
    enabled: Boolean(selectedId),
  });

  const refreshTransfer = (transfer: TransferRecord) => {
    setSelectedId(transfer.id);
    void queryClient.invalidateQueries({ queryKey: ["transfer-detail", transfer.id] });
    void queryClient.invalidateQueries({ queryKey: ["transfers"] });
    void queryClient.invalidateQueries({
      queryKey: ["transfer-receipts", transfer.id],
    });
    void queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
    void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
  };

  const create = useMutation({
    mutationFn: () =>
      createTransfer({ fromLocationId, toLocationId, lines: draftLines }),
    onSuccess: (transfer) => {
      transferDraft.clear();
      refreshTransfer(transfer);
    },
  });
  const dispatch = useMutation({
    mutationFn: () => {
      if (!active) throw new Error("Reload the transfer before dispatching.");
      return dispatchTransfer(active.id, active.version);
    },
    onSuccess: refreshTransfer,
  });
  const cancel = useMutation({
    mutationFn: () => {
      if (!active) throw new Error("Reload the transfer before cancelling.");
      return cancelTransfer(active.id, active.version);
    },
    onSuccess: refreshTransfer,
  });
  const receive = useMutation({
    mutationFn: () => {
      if (!active) throw new Error("Reload the transfer before receiving stock.");
      const lines = Object.values(receiptLines)
        .filter((line) => line.quantityReceived.trim() !== "")
        .map((line) => ({
          lineId: line.lineId,
          quantityReceived: line.quantityReceived,
          ...(line.discrepancyReason.trim()
            ? { discrepancyReason: line.discrepancyReason.trim() }
            : {}),
        }));
      if (!lines.length) throw new Error("Enter at least one received quantity.");
      if (isFinal && !discrepancyReason.trim())
        throw new Error("Add a reason to finalize a remaining shortage.");
      return receiveTransfer(
        active.id,
        {
          lines,
          isFinal,
          ...(discrepancyReason.trim()
            ? { discrepancyReason: discrepancyReason.trim() }
            : {}),
        },
        active.version,
      );
    },
    onSuccess: (transfer) => {
      receiptDraft.clear();
      setReceiptLines({});
      setIsFinal(false);
      setDiscrepancyReason("");
      refreshTransfer(transfer);
    },
  });

  if (locations.isPending || products.isPending)
    return <LoadingState label="Loading transfer workspace" />;
  const savedDraftLines = recordArray<DraftLine>(transferDraft.values?.lines);
  const savedReceiptDraftValues = receiptDraft.values ?? receiptDraft.staleValues;
  const addDraftLine = () => {
    const next = [...draftLines, { productId: "", quantity: "1" }];
    setDraftLines(next);
    transferDraft.save({ fromLocationId, toLocationId, lines: next });
  };
  const updateDraftLine = (index: number, patch: Partial<DraftLine>) => {
    const next = draftLines.map((line, position) =>
      position === index ? { ...line, ...patch } : line,
    );
    setDraftLines(next);
    transferDraft.save({ fromLocationId, toLocationId, lines: next });
  };

  return (
    <section className="flex flex-col gap-6" aria-label="Stock transfers">
      <section
        className="flex flex-col gap-3 rounded-md border p-4"
        aria-labelledby="new-transfer-heading"
      >
        <h2 id="new-transfer-heading" className="text-lg font-semibold">
          Create transfer draft
        </h2>
        {transferDraft.values ? (
          <div role="status" className="flex items-center gap-2">
            <span>
              A saved transfer draft is available for this user and source location.
            </span>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const saved = transferDraft.values ?? {};
                setFromLocationOverride(
                  typeof saved.fromLocationId === "string"
                    ? saved.fromLocationId
                    : null,
                );
                setToLocationId(
                  typeof saved.toLocationId === "string" ? saved.toLocationId : "",
                );
                setDraftLines(
                  savedDraftLines.length
                    ? savedDraftLines
                    : [{ productId: "", quantity: "1" }],
                );
              }}
            >
              Restore saved draft
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                transferDraft.clear();
              }}
            >
              Discard saved draft
            </Button>
          </div>
        ) : null}
        {transferDraft.storageWarning ? (
          <p role="status">{transferDraft.storageWarning}</p>
        ) : null}
        <SelectField
          label="From location"
          required
          value={fromLocationId}
          options={(locations.data ?? []).map((location) => ({
            value: location.id,
            label: location.name,
          }))}
          onChange={(event) => {
            setFromLocationOverride(event.target.value);
          }}
        />
        <SelectField
          label="To location"
          required
          value={toLocationId}
          options={(locations.data ?? [])
            .filter((location) => location.id !== fromLocationId)
            .map((location) => ({ value: location.id, label: location.name }))}
          onChange={(event) => {
            setToLocationId(event.target.value);
            transferDraft.save({
              fromLocationId,
              toLocationId: event.target.value,
              lines: draftLines,
            });
          }}
        />
        <div className="flex flex-col gap-3" aria-label="Transfer draft lines">
          {draftLines.map((line, index) => (
            <div
              key={`line-${String(index)}`}
              className="grid gap-2 md:grid-cols-[minmax(12rem,1fr)_12rem_auto]"
            >
              <SelectField
                label={`Product ${String(index + 1)}`}
                required
                value={line.productId}
                options={(products.data?.items ?? []).map((product) => ({
                  value: product.id,
                  label: product.name,
                }))}
                onChange={(event) => {
                  updateDraftLine(index, { productId: event.target.value });
                }}
              />
              <TextField
                label="Quantity to dispatch"
                required
                inputMode="decimal"
                value={line.quantity}
                onChange={(event) => {
                  updateDraftLine(index, { quantity: event.target.value });
                }}
              />
              <Button
                type="button"
                variant="ghost"
                disabled={draftLines.length === 1}
                onClick={() => {
                  const next = draftLines.filter((_, position) => position !== index);
                  setDraftLines(next);
                  transferDraft.save({ fromLocationId, toLocationId, lines: next });
                }}
              >
                Remove line
              </Button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={addDraftLine}>
            Add line
          </Button>
          <Button
            type="button"
            onClick={() => {
              create.mutate();
            }}
            disabled={
              !fromLocationId ||
              !toLocationId ||
              draftLines.some((line) => !line.productId || !line.quantity.trim())
            }
          >
            Save transfer draft
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              transferDraft.save({ fromLocationId, toLocationId, lines: draftLines })
            }
          >
            Save form for later
          </Button>
        </div>
        {create.error ? <ProblemSummary problem={toProblem(create.error)} /> : null}
        {transferDraft.dialog}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="transfer-list-heading">
        <div className="flex flex-wrap items-end gap-3">
          <h2 id="transfer-list-heading" className="mr-auto text-lg font-semibold">
            Saved transfers
          </h2>
          <SelectField
            label="Status"
            value={statusFilter}
            options={[
              { value: "", label: "All statuses" },
              { value: "Draft", label: "Draft" },
              { value: "Dispatched", label: "In transit" },
              { value: "Received", label: "Received" },
              { value: "ReceivedWithDiscrepancy", label: "Received with discrepancy" },
              { value: "Cancelled", label: "Cancelled" },
            ]}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          />
        </div>
        {list.isPending ? (
          <LoadingState label="Loading saved transfers" />
        ) : (
          <ul className="flex flex-col gap-2">
            {(list.data?.items ?? []).map((transfer) => (
              <li key={transfer.id}>
                <Button
                  type="button"
                  variant="outline"
                  aria-current={selectedId === transfer.id ? "true" : undefined}
                  onClick={() => {
                    setSelectedId(transfer.id);
                    setReceiptPage(1);
                    setReceiptLines({});
                    setIsFinal(false);
                    setDiscrepancyReason("");
                  }}
                >
                  Open {transfer.status.toLowerCase()} transfer{" "}
                  {transfer.id.slice(0, 8)} · {transfer.totalReceived} received /{" "}
                  {transfer.totalOutstanding} outstanding
                </Button>
                <a
                  className="ml-2 underline"
                  href={`/inventory/transfers/${transfer.id}`}
                >
                  Open saved transfer page
                </a>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page <= 1}
            onClick={() => {
              setPage((current) => Math.max(1, current - 1));
            }}
          >
            Previous transfers
          </Button>
          <span>
            Page {page} · {list.data?.totalCount ?? 0} transfers
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={!list.data?.hasNext}
            onClick={() => {
              setPage((current) => current + 1);
            }}
          >
            Next transfers
          </Button>
        </div>
      </section>

      {selectedId ? (
        <section
          className="flex flex-col gap-3 rounded-md border p-4"
          aria-labelledby="transfer-detail-heading"
        >
          {detail.isPending ? (
            <LoadingState label="Loading saved transfer detail" />
          ) : active ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <h2
                  id="transfer-detail-heading"
                  className="mr-auto text-lg font-semibold"
                >
                  Transfer {active.id.slice(0, 8)}
                </h2>
                <span role="status">
                  {active.status} · {active.protocolVersion}
                </span>
                {active.finalShortage ? (
                  <span role="status">Final shortage recorded</span>
                ) : null}
              </div>
              <p>
                From{" "}
                {locations.data?.find(
                  (location) => location.id === active.fromLocationId,
                )?.name ?? active.fromLocationId}{" "}
                to{" "}
                {locations.data?.find((location) => location.id === active.toLocationId)
                  ?.name ?? active.toLocationId}
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col">Dispatched</th>
                      <th scope="col">Received cumulatively</th>
                      <th scope="col">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {active.lines.map((line) => (
                      <tr key={line.id}>
                        <th scope="row" className="text-left">
                          {products.data?.items.find(
                            (product) => product.id === line.productId,
                          )?.name ?? line.productId}
                        </th>
                        <td>{line.quantityDispatched}</td>
                        <td>{line.cumulativeQuantityReceived}</td>
                        <td>{line.outstandingQuantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {active.discrepancyReason ? (
                <p>Latest discrepancy: {active.discrepancyReason}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {active.status === "Draft" ? (
                  <>
                    <Button
                      type="button"
                      onClick={() => {
                        dispatch.mutate();
                      }}
                    >
                      Dispatch transfer
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        cancel.mutate();
                      }}
                    >
                      Cancel draft
                    </Button>
                  </>
                ) : null}
              </div>
              {active.status === "Dispatched" ? (
                <div className="flex flex-col gap-3 rounded-md bg-muted/30 p-3">
                  <h3 className="font-medium">Record a delivery</h3>
                  {savedReceiptDraftValues ? (
                    <div role="status" className="flex flex-wrap items-center gap-2">
                      <span>
                        {receiptDraft.status === "stale"
                          ? "This saved receipt belongs to an earlier transfer version; review it before resubmitting."
                          : "A saved receipt draft is available for this transfer version."}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          const values = savedReceiptDraftValues;
                          const saved = recordArray<ReceiptDraftLine>(values.lines);
                          setReceiptLines(
                            Object.fromEntries(
                              saved.map((line) => [line.lineId, line]),
                            ),
                          );
                          setIsFinal(values.finalizeShortage === true);
                          setDiscrepancyReason(
                            typeof values.discrepancyNotes === "string"
                              ? values.discrepancyNotes
                              : "",
                          );
                          if (receiptDraft.status === "stale") receiptDraft.clear();
                        }}
                      >
                        {receiptDraft.status === "stale"
                          ? "Review stale receipt"
                          : "Restore receipt draft"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          receiptDraft.clear();
                        }}
                      >
                        Discard receipt draft
                      </Button>
                    </div>
                  ) : null}
                  {active.lines.map((line) => {
                    const value = receiptLines[line.id] ?? {
                      lineId: line.id,
                      quantityReceived: "",
                      discrepancyReason: "",
                    };
                    return (
                      <div
                        key={line.id}
                        className="grid gap-2 md:grid-cols-[1fr_12rem_1fr]"
                      >
                        <p>
                          {products.data?.items.find(
                            (product) => product.id === line.productId,
                          )?.name ?? line.productId}{" "}
                          · {line.outstandingQuantity} still outstanding
                        </p>
                        <TextField
                          label="Quantity received now"
                          inputMode="decimal"
                          value={value.quantityReceived}
                          onChange={(event) => {
                            const next = {
                              ...receiptLines,
                              [line.id]: {
                                ...value,
                                quantityReceived: event.target.value,
                              },
                            };
                            setReceiptLines(next);
                            receiptDraft.save({
                              lines: Object.values(next),
                              discrepancyNotes: discrepancyReason,
                              finalizeShortage: isFinal,
                            });
                          }}
                        />
                        <TextField
                          label="Line discrepancy note"
                          value={value.discrepancyReason}
                          onChange={(event) => {
                            const next = {
                              ...receiptLines,
                              [line.id]: {
                                ...value,
                                discrepancyReason: event.target.value,
                              },
                            };
                            setReceiptLines(next);
                            receiptDraft.save({
                              lines: Object.values(next),
                              discrepancyNotes: discrepancyReason,
                              finalizeShortage: isFinal,
                            });
                          }}
                        />
                      </div>
                    );
                  })}
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isFinal}
                      onChange={(event) => {
                        setIsFinal(event.target.checked);
                        receiptDraft.save({
                          lines: Object.values(receiptLines),
                          discrepancyNotes: discrepancyReason,
                          finalizeShortage: event.target.checked,
                        });
                      }}
                    />
                    Finalize and close any remaining shortage
                  </label>
                  {isFinal ? (
                    <TextField
                      label="Final discrepancy reason"
                      required
                      value={discrepancyReason}
                      onChange={(event) => {
                        setDiscrepancyReason(event.target.value);
                        receiptDraft.save({
                          lines: Object.values(receiptLines),
                          discrepancyNotes: event.target.value,
                          finalizeShortage: isFinal,
                        });
                      }}
                    />
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={
                        receive.isPending || (isFinal && !discrepancyReason.trim())
                      }
                      onClick={() => {
                        receive.mutate();
                      }}
                    >
                      Save receipt
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        receiptDraft.save({
                          lines: Object.values(receiptLines),
                          discrepancyNotes: discrepancyReason,
                          finalizeShortage: isFinal,
                        })
                      }
                    >
                      Save receipt form for later
                    </Button>
                  </div>
                  {receiptDraft.status === "stale" ? (
                    <p role="alert">
                      The transfer changed since this receipt draft was saved. Review
                      the saved quantities before restoring them.
                    </p>
                  ) : null}
                  {receiptDraft.storageWarning ? (
                    <p role="status">{receiptDraft.storageWarning}</p>
                  ) : null}
                  {receiptDraft.dialog}
                </div>
              ) : null}
              <section
                aria-labelledby="receipt-history-heading"
                className="flex flex-col gap-2"
              >
                <h3 id="receipt-history-heading" className="font-medium">
                  Receipt history
                </h3>
                {(receipts.data?.items ?? []).map((receipt) => (
                  <article key={receipt.id} className="rounded border p-2">
                    <p>
                      {new Date(receipt.receivedAt).toLocaleString()} ·{" "}
                      {receipt.isFinal ? "Final receipt" : "Delivery"}
                      {receipt.finalShortage ? " · final shortage" : ""}
                    </p>
                    <ul>
                      {receipt.lines.map((line) => (
                        <li key={line.transferLineId}>
                          {line.quantityReceived} received;{" "}
                          {line.outstandingQuantityAfter} outstanding after this
                          delivery
                          {line.discrepancyReason ? ` · ${line.discrepancyReason}` : ""}
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={receiptPage <= 1}
                    onClick={() => {
                      setReceiptPage((current) => Math.max(1, current - 1));
                    }}
                  >
                    Previous receipts
                  </Button>
                  <span>
                    Page {receiptPage} · {receipts.data?.totalCount ?? 0} receipts
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!receipts.data?.hasNext}
                    onClick={() => {
                      setReceiptPage((current) => current + 1);
                    }}
                  >
                    Next receipts
                  </Button>
                </div>
              </section>
              {[
                dispatch.error,
                cancel.error,
                receive.error,
                detail.error,
                receipts.error,
              ]
                .filter(Boolean)
                .map((error, index) => (
                  <ProblemSummary key={index} problem={toProblem(error)} />
                ))}
            </>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
