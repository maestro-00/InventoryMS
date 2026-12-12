import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import {
  fetchPurchaseOrderDetail,
  recordSupplierInvoiceGuarded,
} from "../api/purchasing-api";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import {
  clearMutationHandle,
  createMutationHandle,
  findMutationHandle,
  sendMutation,
  type MutationHandle,
} from "../../../shared/api/client/operation-recovery";

export function SupplierInvoiceForm({
  supplierId,
  purchaseOrderId,
  productId,
  orderedUnitCost,
  orderLines,
  locationId,
  baseVersion,
}: {
  supplierId: string;
  purchaseOrderId?: string;
  productId: string;
  orderedUnitCost: string;
  orderLines?: Array<{
    productId: string;
    description: string;
    orderedQty: string;
    unitCost: string;
  }>;
  locationId?: string;
  baseVersion?: string;
}) {
  const { session } = useSession();
  const draftLocationId = locationId ?? session?.locationScope[0] ?? "";
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: draftLocationId,
    }),
    [session?.userId, session?.tenantId, draftLocationId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "supplierInvoice" as const,
      recordId: `${purchaseOrderId ?? "unlinked"}:new`,
      locationId: draftLocationId,
    }),
    [purchaseOrderId, draftLocationId],
  );
  const draft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ...(baseVersion ? { baseVersion } : {}),
    ready: Boolean(session && draftLocationId && purchaseOrderId && baseVersion),
  });
  const restoredValues =
    draft.values?.purchaseOrderId === purchaseOrderId ? draft.values : null;
  const restoredLines = Array.isArray(restoredValues?.lines)
    ? restoredValues.lines.flatMap((item, index) => {
        if (typeof item !== "object" || item === null || Array.isArray(item)) return [];
        const line = item as Record<string, unknown>;
        if (typeof line.productId !== "string") return [];
        const inputValue = (value: unknown) =>
          typeof value === "string" || typeof value === "number" ? String(value) : "";
        return [
          {
            key: `${line.productId}:${String(index)}`,
            quantity: inputValue(line.qty),
            price: inputValue(line.unitPrice),
            selected: line.selected !== false,
          },
        ];
      })
    : [];
  const [invoiceNumber, setInvoiceNumber] = useState(
    typeof restoredValues?.invoiceNumber === "string"
      ? restoredValues.invoiceNumber
      : "",
  );
  const [invoiceDate, setInvoiceDate] = useState(
    typeof restoredValues?.invoiceDate === "string"
      ? restoredValues.invoiceDate
      : new Date().toISOString().slice(0, 10),
  );
  const lines = orderLines?.length
    ? orderLines
    : [
        {
          productId,
          description: "Order line",
          orderedQty: "20",
          unitCost: orderedUnitCost,
        },
      ];
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(restoredLines.map((line) => [line.key, line.quantity])),
  );
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(restoredLines.map((line) => [line.key, line.price])),
  );
  const [selectedLines, setSelectedLines] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(restoredLines.map((line) => [line.key, line.selected])),
  );
  const [staleOrder, setStaleOrder] = useState(false);
  const operationRef = useRef<MutationHandle | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: {
      supplierId: string;
      purchaseOrderId: string;
      invoiceNumber: string;
      invoiceDate: string;
      lines: Array<{ productId: string; qty: number; unitPrice: number }>;
    }) => {
      if (!baseVersion || !session)
        throw new Error("Reload the purchase order before recording its invoice.");
      const scope = { tenantId: session.tenantId, userId: session.userId };
      const operationKind = "purchasing.supplier-invoice.v2";
      const handle =
        operationRef.current ??
        (await findMutationHandle({ ...scope, operationKind, payload: input }));
      if (!handle) {
        const latest = await fetchPurchaseOrderDetail(input.purchaseOrderId);
        if (latest.etag !== baseVersion) {
          setStaleOrder(true);
          throw new Error("Purchase order changed after this form opened.");
        }
      }
      operationRef.current =
        handle ??
        (await createMutationHandle({ ...scope, operationKind, payload: input }));
      const saved = await sendMutation(
        operationRef.current,
        input,
        (payload, identity) =>
          recordSupplierInvoiceGuarded(payload, baseVersion, identity.idempotencyKey),
        scope,
      );
      return saved.result;
    },
    onSuccess: () => {
      if (operationRef.current) clearMutationHandle(operationRef.current);
      operationRef.current = null;
      draft.clear();
    },
  });
  const problem = toProblem(mutation.error);
  const reviewedLines = lines.flatMap((line, index) => {
    const key = `${line.productId}:${String(index)}`;
    if (selectedLines[key] === false) return [];
    const quantity = Number(quantities[key] ?? line.orderedQty);
    const unitPrice = Number(prices[key] ?? line.unitCost);
    return [
      {
        ...line,
        quantity,
        unitPrice,
        variance: (unitPrice - Number(line.unitCost)) * quantity,
      },
    ];
  });
  const priceVariance = reviewedLines.reduce((sum, line) => sum + line.variance, 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate({
      supplierId,
      purchaseOrderId: purchaseOrderId ?? "",
      invoiceNumber,
      invoiceDate: new Date(invoiceDate).toISOString(),
      lines: lines.flatMap((line, index) => {
        if (selectedLines[`${line.productId}:${String(index)}`] === false) return [];
        const key = `${line.productId}:${String(index)}`;
        return [
          {
            productId: line.productId,
            qty: Number(quantities[key] ?? line.orderedQty),
            unitPrice: Number(prices[key] ?? line.unitCost),
          },
        ];
      }),
    });
  }

  function saveDraft(next: {
    invoiceNumber?: string;
    invoiceDate?: string;
    quantities?: Record<string, string>;
    prices?: Record<string, string>;
    selected?: Record<string, boolean>;
  }) {
    const nextQuantities = next.quantities ?? quantities;
    const nextPrices = next.prices ?? prices;
    const nextSelected = next.selected ?? selectedLines;
    draft.save({
      supplierId,
      purchaseOrderId,
      invoiceNumber: next.invoiceNumber ?? invoiceNumber,
      invoiceDate: next.invoiceDate ?? invoiceDate,
      lines: lines.map((line, index) => {
        const key = `${line.productId}:${String(index)}`;
        return {
          productId: line.productId,
          qty: nextQuantities[key] ?? line.orderedQty,
          unitPrice: nextPrices[key] ?? line.unitCost,
          selected: nextSelected[key] !== false,
        };
      }),
    });
  }

  return (
    <form aria-label="Supplier invoice" className="space-y-3" onSubmit={submit}>
      <h2>Match supplier invoice</h2>
      {staleOrder ? (
        <p role="alert">
          The purchase order changed. Reload it and review invoice matching against the
          current lines before saving.
        </p>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">
          Recovered your invoice number, selected lines, quantities, and prices.
        </p>
      ) : null}
      {draft.staleValues ? (
        <p role="alert">
          This invoice draft was based on an older order version. Discard it and reload
          the order before continuing.{" "}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              draft.clear();
            }}
          >
            Discard saved invoice
          </Button>
        </p>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      <TextField
        label="Invoice number"
        required
        value={invoiceNumber}
        onChange={(event) => {
          setInvoiceNumber(event.target.value);
          saveDraft({ invoiceNumber: event.target.value });
        }}
      />
      <TextField
        label="Invoice date"
        type="date"
        required
        value={invoiceDate}
        onChange={(event) => {
          setInvoiceDate(event.target.value);
          saveDraft({ invoiceDate: event.target.value });
        }}
      />
      {lines.map((line, index) => {
        const key = `${line.productId}:${String(index)}`;
        return (
          <fieldset key={key} className="space-y-2 rounded border p-3">
            <legend>{line.description}</legend>
            <label>
              <input
                type="checkbox"
                checked={selectedLines[key] !== false}
                onChange={(event) => {
                  const next = { ...selectedLines, [key]: event.target.checked };
                  setSelectedLines(next);
                  saveDraft({ selected: next });
                }}
              />{" "}
              Match this invoice line
            </label>
            <p>
              Ordered quantity: {line.orderedQty}; ordered unit cost: {line.unitCost}
            </p>
            <TextField
              label={`${line.description} invoice quantity`}
              required
              inputMode="decimal"
              value={quantities[key] ?? line.orderedQty}
              onChange={(event) => {
                const next = { ...quantities, [key]: event.target.value };
                setQuantities(next);
                saveDraft({ quantities: next });
              }}
            />
            <TextField
              label={`${line.description} invoice unit price`}
              required
              inputMode="decimal"
              value={prices[key] ?? line.unitCost}
              onChange={(event) => {
                const next = { ...prices, [key]: event.target.value };
                setPrices(next);
                saveDraft({ prices: next });
              }}
            />
          </fieldset>
        );
      })}
      <section aria-label="Invoice variance review" className="rounded border p-3">
        <h3>Review selected invoice lines</h3>
        <ul>
          {reviewedLines.map((line, index) => (
            <li key={`${line.productId}:${String(index)}`}>
              {line.description}: {line.quantity} × {line.unitPrice.toFixed(2)} (ordered{" "}
              {line.unitCost}; variance {line.variance.toFixed(2)})
            </li>
          ))}
        </ul>
        <p>
          Selected invoice total:{" "}
          {reviewedLines
            .reduce((sum, line) => sum + line.quantity * line.unitPrice, 0)
            .toFixed(2)}
        </p>
        <p>Total price variance: {priceVariance.toFixed(2)}</p>
      </section>
      <Button
        type="submit"
        disabled={mutation.isPending || reviewedLines.length === 0 || !baseVersion}
      >
        Record invoice
      </Button>
      {!baseVersion ? (
        <p role="status">Reload the purchase order before saving its invoice.</p>
      ) : null}
      {mutation.data?.hasPriceVariance ? (
        <p role="status">Price difference flagged on one or more lines.</p>
      ) : null}
      {mutation.data && !mutation.data.hasPriceVariance ? (
        <p role="status">Invoice matched without price variance.</p>
      ) : null}
    </form>
  );
}
