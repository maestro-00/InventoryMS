import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Alert, AlertDescription, AlertTitle } from "../../../shared/ui/alert";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import type { ProductRecord } from "../../catalogue/products/api/products-api";
import type { SaleRecord } from "../sales/api/sales-api";
import { fetchSale } from "../sales/api/sales-api";
import {
  commitReviewedReturn,
  commitReviewedExchange,
  commitReviewedVoid,
  lookupSales,
  reviewExchange,
  reviewReturn,
  reviewVoid,
  type AfterSaleReview,
  type AfterSaleReviewRequest,
  type ReturnTransaction,
} from "./api/after-sale-api";
import { eligibleReturnQty } from "./eligible-return";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { ManagerApprovalDialog } from "./manager-approval-dialog";

export function AfterSalePanel({
  registerId,
  shiftId,
  products,
  initialSale,
  approvalId,
  compact = false,
  showLookup = true,
}: {
  registerId: string;
  shiftId: string;
  products: ProductRecord[];
  initialSale?: SaleRecord | null;
  /** Set only after the scoped manager challenge has been verified. */
  approvalId?: string;
  compact?: boolean;
  showLookup?: boolean;
}) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const [receiptNumber, setReceiptNumber] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [lookedUpSale, setLookedUpSale] = useState<SaleRecord | null>(null);
  const sale = lookedUpSale ?? initialSale ?? null;
  const [lookupError, setLookupError] = useState<unknown>(null);
  const [review, setReview] = useState<AfterSaleReview | null>(null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [verifiedApprovalId, setVerifiedApprovalId] = useState<string | undefined>();
  const userChangedSelection = useRef(false);
  const operationKey = useRef<string | null>(null);
  const [operationKeyForDialog, setOperationKeyForDialog] = useState("");
  const clearReview = useCallback(() => {
    setReview(null);
    setVerifiedApprovalId(undefined);
    setApprovalDialogOpen(false);
  }, []);
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: sale?.locationId ?? "",
    }),
    [session?.userId, session?.tenantId, sale?.locationId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "afterSaleSelection" as const,
      recordId: sale?.id ?? "new",
      locationId: sale?.locationId ?? "",
    }),
    [sale?.id, sale?.locationId],
  );
  const draft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ready: Boolean(session?.userId && session.tenantId && sale),
  });
  const restoredSelection = useMemo(() => {
    if (draft.status !== "restored" || !sale || draft.values?.sourceSaleId !== sale.id)
      return null;
    const savedLines = draft.values.selectedLines;
    const saved: unknown = Array.isArray(savedLines) ? savedLines[0] : null;
    const value =
      typeof saved === "object" && saved !== null && !Array.isArray(saved)
        ? (saved as Record<string, unknown>)
        : null;
    const savedLineId = typeof value?.lineId === "string" ? value.lineId : null;
    const currentLine = sale.lines.find((item) => item.id === savedLineId);
    return {
      lineId:
        currentLine && Number(eligibleReturnQty(currentLine)) > 0
          ? currentLine.id
          : null,
      quantity: typeof value?.quantity === "string" ? value.quantity : "1",
      disposition:
        value?.disposition === "Quarantine"
          ? ("Quarantine" as const)
          : ("ToStock" as const),
      replacementId:
        Array.isArray(draft.values.replacementProductIds) &&
        typeof draft.values.replacementProductIds[0] === "string"
          ? draft.values.replacementProductIds[0]
          : null,
      reason: typeof draft.values.reason === "string" ? draft.values.reason : "",
    };
  }, [draft.status, draft.values, sale]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(
    restoredSelection?.lineId ?? null,
  );
  const [qty, setQty] = useState(restoredSelection?.quantity ?? "1");
  const [disposition, setDisposition] = useState<"ToStock" | "Quarantine">(
    restoredSelection?.disposition ?? "ToStock",
  );
  const [reason, setReason] = useState(restoredSelection?.reason ?? "");
  const [replacementId, setReplacementId] = useState<string | null>(
    restoredSelection?.replacementId ?? null,
  );

  const previousSaleId = useRef(sale?.id);
  useEffect(() => {
    if (previousSaleId.current === sale?.id) return;
    previousSaleId.current = sale?.id;
    userChangedSelection.current = false;
    setSelectedLineId(null);
    clearReview();
    operationKey.current = null;
    setOperationKeyForDialog("");
  }, [clearReview, sale?.id]);

  const saveDraft = (next: {
    lineId?: string | null;
    quantity?: string;
    nextDisposition?: "ToStock" | "Quarantine";
    nextReason?: string;
    nextReplacementId?: string | null;
  }) => {
    if (!sale) return;
    draft.save({
      sourceSaleId: sale.id,
      selectedLines: next.lineId
        ? [
            {
              lineId: next.lineId,
              quantity: next.quantity ?? qty,
              disposition: next.nextDisposition ?? disposition,
            },
          ]
        : [],
      replacementProductIds: next.nextReplacementId
        ? [next.nextReplacementId]
        : replacementId
          ? [replacementId]
          : [],
      reason: next.nextReason ?? reason,
    });
  };

  const lookup = useMutation({
    mutationFn: async () => {
      const matches = await lookupSales({ receiptNumber, search: searchTerm });
      const matchedSale = matches[0];
      return matchedSale ? fetchSale(matchedSale.id) : null;
    },
    onSuccess: (matchedSale) => {
      setLookedUpSale(matchedSale);
      setLookupError(null);
    },
    onError: (error) => {
      setLookupError(error);
    },
  });

  const reviewRequest = (
    action: "return" | "exchange" = "return",
  ): AfterSaleReviewRequest => {
    const line = sale?.lines.find((item) => item.id === selectedLineId);
    if (!sale || !line) throw new Error("Choose an eligible sale item first.");
    return {
      saleId: sale.id,
      action,
      lines: [{ saleLineId: line.id, quantity: qty, disposition }],
      ...(action === "exchange"
        ? {
            registerId,
            shiftId,
            replacementLines: replacementId
              ? [{ productId: replacementId, quantity: "1" }]
              : [],
            payments: [],
          }
        : {}),
    };
  };

  const reviewing = useMutation({
    mutationFn: (action: "return" | "exchange" | "void") => {
      if (!sale || !sale.etag)
        throw new Error("Refresh this sale before reviewing this action.");
      if (action === "void") return reviewVoid(sale.id, reason, sale.etag);
      if (action === "exchange")
        return reviewExchange(reviewRequest("exchange"), sale.etag);
      return reviewReturn(reviewRequest(), sale.etag);
    },
    onSuccess: (result) => {
      setReview(result);
      operationKey.current = crypto.randomUUID();
      setOperationKeyForDialog(operationKey.current);
      setVerifiedApprovalId(undefined);
      setApprovalDialogOpen(result.approvalRequired);
    },
  });

  const returning = useMutation<ReturnTransaction | SaleRecord, unknown>({
    mutationFn: () => {
      if (!review || !sale) throw new Error("Review this action before committing it.");
      const idempotencyKey =
        operationKey.current ?? (operationKey.current = crypto.randomUUID());
      const actualApprovalId = verifiedApprovalId ?? approvalId;
      const approved = actualApprovalId ? { approvalId: actualApprovalId } : {};
      if (review.action === "void")
        return commitReviewedVoid({
          saleId: sale.id,
          reason,
          reviewed: review,
          idempotencyKey,
          ...approved,
        });
      if (review.action === "exchange")
        return commitReviewedExchange({
          review: reviewRequest("exchange"),
          reviewed: review,
          idempotencyKey,
          reason,
          ...approved,
        });
      return commitReviewedReturn({
        review: reviewRequest(),
        reviewed: review,
        idempotencyKey,
        reason,
        ...approved,
      });
    },
    onSuccess: () => {
      draft.clear();
      setSelectedLineId(null);
      clearReview();
      setVerifiedApprovalId(undefined);
      setApprovalDialogOpen(false);
      operationKey.current = null;
      setOperationKeyForDialog("");
      if (sale) void queryClient.invalidateQueries({ queryKey: ["sale", sale.id] });
    },
  });

  const line = sale?.lines.find((item) => item.id === selectedLineId);
  const eligibleLines =
    sale?.lines.filter((item) => Number(eligibleReturnQty(item)) > 0) ?? [];

  return (
    <section className="flex flex-col gap-4" aria-label="Returns and exchanges">
      {draft.dialog}
      {sale && review ? (
        <ManagerApprovalDialog
          open={approvalDialogOpen}
          onOpenChange={setApprovalDialogOpen}
          reviewId={review.reviewToken}
          review={
            review.action === "void"
              ? { saleId: sale.id, action: "void", reason }
              : reviewRequest(review.action === "exchange" ? "exchange" : "return")
          }
          operationKind={review.action}
          idempotencyKey={operationKeyForDialog}
          onApproved={setVerifiedApprovalId}
        />
      ) : null}
      {!compact && showLookup ? (
        <>
          <TextField
            label="Receipt number"
            value={receiptNumber}
            onChange={(event) => {
              setReceiptNumber(event.target.value);
            }}
          />
          <TextField
            label="Search sale history"
            value={searchTerm}
            onChange={(event) => {
              setSearchTerm(event.target.value);
            }}
          />
          <Button
            type="button"
            onClick={() => {
              lookup.mutate();
            }}
          >
            Find sale
          </Button>
        </>
      ) : compact ? (
        <p className="text-sm text-muted-foreground">
          Return or void this sale without leaving the receipt.
        </p>
      ) : null}
      {toProblem(lookupError) ? (
        <ProblemSummary problem={toProblem(lookupError)} />
      ) : null}

      {sale ? (
        <div className="flex flex-col gap-3">
          {eligibleLines.length === 0 ? (
            <p>This sale has no eligible lines for return.</p>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Choose the item to return</legend>
              {eligibleLines.map((item) => (
                <label key={item.id} className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedLineId === item.id}
                    aria-label={`Select ${item.productName} for return`}
                    onChange={(event) => {
                      userChangedSelection.current = true;
                      const nextLineId = event.target.checked ? item.id : null;
                      setSelectedLineId(nextLineId);
                      setQty("1");
                      clearReview();
                      saveDraft({ lineId: nextLineId, quantity: "1" });
                    }}
                  />
                  <span>
                    {item.productName} · {item.qty} total, {item.qtyReturned} returned
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {line ? (
            <>
              <p>{eligibleReturnQty(line)} eligible</p>
              <TextField
                label={`Return quantity for ${line.productName}`}
                inputMode="decimal"
                value={qty}
                onChange={(event) => {
                  userChangedSelection.current = true;
                  setQty(event.target.value);
                  clearReview();
                  saveDraft({ lineId: selectedLineId, quantity: event.target.value });
                }}
              />
              <SelectField
                label={`Disposition for ${line.productName}`}
                value={disposition}
                options={[
                  { value: "ToStock", label: "ToStock" },
                  { value: "Quarantine", label: "Quarantine" },
                ]}
                onChange={(event) => {
                  clearReview();
                  const nextDisposition = event.target.value as
                    "ToStock" | "Quarantine";
                  setDisposition(nextDisposition);
                  saveDraft({ lineId: selectedLineId, nextDisposition });
                }}
              />
            </>
          ) : null}
          {eligibleLines.length > 0 ? (
            <>
              <Button
                type="button"
                disabled={!line}
                onClick={() => {
                  reviewing.mutate("return");
                }}
              >
                {line ? `Review return for ${line.productName}` : "Review return"}
              </Button>
              {review ? (
                <section
                  className="rounded-md border p-3"
                  aria-label="After-sale review"
                >
                  <h3 className="font-medium">
                    Review {review.action} for{" "}
                    {review.lines.map((item) => item.productName).join(", ") || sale.id}
                  </h3>
                  <p>
                    {review.lines
                      .map((item) => `${item.quantity} × ${item.productName}`)
                      .join("; ")}
                  </p>
                  <p>Returned value: {formatGhanaMoney(review.affectedTotal)}</p>
                  {review.replacementLines.length ? (
                    <p>
                      Replacement total: {formatGhanaMoney(review.replacementTotal)}
                    </p>
                  ) : null}
                  {review.action !== "void" ? (
                    <p>Refund: {formatGhanaMoney(review.refundTotal)}</p>
                  ) : null}
                  {review.action === "exchange" ? (
                    <p>Balance due: {formatGhanaMoney(review.balanceDue)}</p>
                  ) : null}
                  {review.approvalRequired && !(verifiedApprovalId ?? approvalId) ? (
                    <Button
                      type="button"
                      onClick={() => {
                        setApprovalDialogOpen(true);
                      }}
                    >
                      Request manager approval
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    disabled={
                      review.approvalRequired && !(verifiedApprovalId ?? approvalId)
                    }
                    onClick={() => {
                      returning.mutate();
                    }}
                  >{`Confirm reviewed ${review.action}`}</Button>
                  <Button type="button" variant="outline" onClick={clearReview}>
                    Edit selection
                  </Button>
                </section>
              ) : null}
            </>
          ) : null}
          {!compact ? (
            <>
              <ul className="flex flex-wrap gap-2">
                {products.map((product) => (
                  <li key={product.id}>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setReplacementId(product.id);
                        clearReview();
                        saveDraft({
                          lineId: selectedLineId,
                          nextReplacementId: product.id,
                        });
                      }}
                    >
                      Add {product.name}
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                disabled={!line || !replacementId}
                onClick={() => {
                  reviewing.mutate("exchange");
                }}
              >
                Review exchange
              </Button>
            </>
          ) : null}

          <TextField
            label="Void reason"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              clearReview();
              saveDraft({ lineId: selectedLineId, nextReason: event.target.value });
            }}
          />
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              reviewing.mutate("void");
            }}
          >
            Review void
          </Button>
          {returning.data ? (
            <Alert role="status" variant="success">
              <AlertTitle>Action recorded</AlertTitle>
              <AlertDescription>
                {"refundTotal" in returning.data
                  ? `Refund: ${formatGhanaMoney(returning.data.refundTotal)}`
                  : "The sale was voided."}
              </AlertDescription>
            </Alert>
          ) : null}
          {toProblem(returning.error) ? (
            <ProblemSummary problem={toProblem(returning.error)} />
          ) : null}
          {toProblem(reviewing.error) ? (
            <ProblemSummary problem={toProblem(reviewing.error)} />
          ) : null}
          {reviewing.error && !toProblem(reviewing.error) ? (
            <p role="alert">
              Could not create a fresh review. Refresh the sale and try again.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
