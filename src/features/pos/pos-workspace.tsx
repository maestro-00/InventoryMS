import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isProblemError } from "../../shared/api/errors/problem-error";
import { formatGhanaMoney } from "../../shared/money/decimal";
import { useSession } from "../../shared/auth/session-context";
import {
  isRegisterUnlocked,
  isRegisterUnlockedForShift,
} from "../../shared/auth/register-auth-store";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/forms/form-field";
import {
  fieldError,
  ProblemSummary,
  toProblem,
} from "../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../shared/ui/states/ui-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../shared/ui/tabs";
import {
  fetchProductByBarcode,
  fetchProducts,
  fetchTaxTreatments,
} from "../catalogue/products/api/products-api";
import { useLocations } from "../inventory/locations/api/location-queries";
import { useActiveLocationId } from "../../shared/location/use-active-location";
import { fetchStock } from "../inventory/opening-stock/api/opening-stock-api";
import { FIRST_SALE_STEP } from "../onboarding/completion";
import { useMarkOnboardingStep } from "../onboarding/mark-onboarding-step";
import {
  fetchRegisters,
  openShiftsQueryKey,
  type RegisterRecord,
  type ShiftRecord,
} from "../registers/registers/api/registers-api";
import { RegisterForm } from "../registers/registers/register-form";
import { OpenShift } from "../registers/shifts/open-shift";
import { useOpenShifts } from "../registers/shifts/use-open-shifts";
import { useOnlineStatus } from "../../shared/hooks/use-online-status";
import { listPendingSales } from "../offline-sync/offline-sale-repository";
import { setPendingSaleCount } from "../offline-sync/pending-sale-count-store";
import { setPosCartActive } from "./pos-location-guard-store";
import { CameraScanner } from "./acquisition/camera-scanner";
import { FavouritesGrid } from "./acquisition/favourites-grid";
import { HardwareScanner } from "./acquisition/hardware-scanner";
import { ProductSearch } from "./acquisition/product-search";
import { UnknownBarcode } from "./acquisition/unknown-barcode";
import { AfterSalePanel } from "./after-sale/after-sale-panel";
import {
  cartErrors,
  cartReducer,
  createCart,
  discountPercentForLine,
  removeLine,
  scanProduct,
  setDiscountPercent,
  setNote,
  setQuantity,
  toSaleLines,
  type CartProduct,
  type CartState,
} from "./cart/cart-store";
import { PaymentPanel } from "./checkout/payment-panel";
import { paymentDifference, previewSale } from "./cart/sale-preview";
import {
  checkSaleStock,
  stockIssueKey,
  StockValidationError,
} from "./checkout/stock-validation";
import {
  completeEligibleOfflineSale,
  type OfflineCompletionResult,
} from "./checkout/offline-checkout";
import {
  completeSale,
  salePaymentInputSchema,
  SaleSubmissionGuard,
} from "./checkout/online-checkout";
import { completeHeldSale, holdSale } from "./held-sales/api/held-sales-api";
import { HeldSalesPanel } from "./held-sales/held-sales-panel";
import { OfflineProvisionalReceipt } from "./receipts/offline-receipt";
import { ReceiptView } from "./receipts/receipt-view";
import { SaleHistory } from "./sales/sale-history";
import type { SaleRecord } from "./sales/api/sales-api";
import { RegisterPinUnlock } from "../registers/pin-unlock/register-pin-unlock";
import { PosPrerequisiteWizard } from "./pos-prerequisite-wizard";

type Panel = "sell" | "receipt" | "history" | "provisional";

export function PosWorkspace({
  preferredShiftId,
}: {
  preferredShiftId?: string;
} = {}) {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const isOnline = useOnlineStatus();
  const locations = useLocations();
  const locationId = useActiveLocationId();
  const markOnboardingStep = useMarkOnboardingStep();
  const canSell = session?.permissions.includes("Sell") === true;

  const registers = useQuery({
    queryKey: ["registers", locationId],
    queryFn: () => fetchRegisters(locationId),
    enabled: locationId !== "",
  });
  const {
    entries: openShiftEntries,
    isPending: openShiftsPending,
    isError: openShiftsError,
    error: openShiftsLoadError,
  } = useOpenShifts({
    enabled: canSell && isOnline && locationId !== "",
    locationId,
  });
  const products = useQuery({
    queryKey: ["pos-products", locationId],
    queryFn: () => fetchProducts({ pageSize: 200 }),
    enabled: isOnline,
  });
  const stock = useQuery({
    queryKey: ["stock", locationId],
    queryFn: () => fetchStock({ locationId, pageSize: 200 }),
    enabled: locationId !== "" && isOnline,
  });

  const [shift, setShift] = useState<ShiftRecord | null>(null);
  const [cart, setCart] = useState<CartState>(() => createCart());
  const taxTreatments = useQuery({
    queryKey: ["pos-tax-treatments"],
    queryFn: fetchTaxTreatments,
    enabled: isOnline && cart.lines.some((line) => Boolean(line.taxTreatmentCode)),
  });
  const [cashReceived, setCashReceived] = useState("");
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const [stockIssues, setStockIssues] = useState(new Map<string, string>());
  const [sale, setSale] = useState<SaleRecord | null>(null);
  const [provisional, setProvisional] = useState<OfflineCompletionResult | null>(null);
  const [panel, setPanel] = useState<Panel>("sell");
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const previousLocationId = useRef(locationId);
  const guard = useRef(
    new SaleSubmissionGuard<
      | { mode: "offline"; result: OfflineCompletionResult }
      | { mode: "online"; result: SaleRecord }
    >(),
  );

  useEffect(() => {
    setPosCartActive(cart.lines.length > 0);
    return () => {
      setPosCartActive(false);
    };
  }, [cart.lines.length]);

  useEffect(() => {
    if (previousLocationId.current && previousLocationId.current !== locationId) {
      setCart(createCart());
      setCashReceived("");
      setClientErrors([]);
      setStockIssues(new Map());
      setShift(null);
      setSale(null);
      setProvisional(null);
      setPanel("sell");
      setUnknownBarcode(null);
    }
    previousLocationId.current = locationId;
  }, [locationId]);

  // Prefer an explicit selection; then ?shiftId= when it matches an open shift;
  // otherwise hydrate the sole server open shift.
  const preferredOpenShift = preferredShiftId
    ? (openShiftEntries.find((entry) => entry.shift.id === preferredShiftId)?.shift ??
      null)
    : null;
  const activeShift =
    shift ??
    preferredOpenShift ??
    (openShiftEntries.length === 1 ? (openShiftEntries[0]?.shift ?? null) : null);

  const resumableEntries = activeShift ? [] : openShiftEntries;

  const onShiftOpened = useCallback(
    (opened: ShiftRecord) => {
      setShift(opened);
      queryClient.setQueryData<ShiftRecord[]>(openShiftsQueryKey, (current = []) => [
        ...current.filter((item) => item.id !== opened.id),
        opened,
      ]);
    },
    [queryClient],
  );

  const onCompleted = useCallback(
    (completed: SaleRecord) => {
      setSale(completed);
      setProvisional(null);
      setPanel("receipt");
      void queryClient.invalidateQueries({ queryKey: ["stock"] });
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["held-sales"] });
      markOnboardingStep(FIRST_SALE_STEP);
    },
    [markOnboardingStep, queryClient],
  );

  const onProvisionalCompleted = (result: OfflineCompletionResult) => {
    setProvisional(result);
    setSale(null);
    setPanel("provisional");
    setCart(createCart());
    setCashReceived("");
    if (session?.tenantId && activeShift?.registerId) {
      void listPendingSales(session.tenantId, activeShift.registerId).then((sales) => {
        setPendingSaleCount(sales.length);
      });
    }
  };

  async function validateOnlineStock() {
    let issues;
    try {
      issues = await checkSaleStock(cart.lines, locationId);
    } catch {
      setClientErrors([
        "Could not check current stock. Check your connection and try the sale again.",
      ]);
      throw new StockValidationError();
    }
    setStockIssues(
      new Map(
        issues.map((issue) => [
          stockIssueKey(issue.productId, issue.variantId),
          issue.message,
        ]),
      ),
    );
    if (issues.length > 0) {
      setClientErrors(issues.map((issue) => issue.message));
      throw new StockValidationError();
    }
    setClientErrors([]);
  }

  const checkout = useMutation({
    mutationFn: async (): Promise<
      | { mode: "offline"; result: OfflineCompletionResult }
      | { mode: "online"; result: SaleRecord }
    > =>
      guard.current.run(async () => {
        const payments = [{ tender: "Cash" as const, amount: cashReceived }];
        if (!isOnline) {
          if (!session?.tenantId) {
            throw new Error("Sign in is required before completing an offline sale.");
          }
          const registerId = activeShift?.registerId ?? "";
          const shiftId = activeShift?.id ?? "";
          const unlocked = shiftId
            ? isRegisterUnlockedForShift(session.tenantId, registerId, shiftId)
            : isRegisterUnlocked(session.tenantId, registerId);
          if (!unlocked) {
            throw new Error(
              "Unlock the till with your register PIN before completing offline sales.",
            );
          }
          return {
            mode: "offline" as const,
            result: await completeEligibleOfflineSale({
              tenantId: session.tenantId,
              registerId,
              shiftId,
              cart,
              payments,
            }),
          };
        }
        await validateOnlineStock();
        return {
          mode: "online" as const,
          result: cart.heldSaleId
            ? await completeHeldSale(
                cart.heldSaleId,
                payments,
                cart.quote ? undefined : cart.lines,
              )
            : await completeSale({
                clientSaleId: cart.clientSaleId,
                registerId: activeShift?.registerId ?? "",
                shiftId: activeShift?.id ?? "",
                lines: toSaleLines(cart),
                payments,
              }),
        };
      }),
    onSuccess: (outcome) => {
      if (outcome.mode === "offline") {
        onProvisionalCompleted(outcome.result);
        return;
      }
      onCompleted(outcome.result);
    },
  });

  const hold = useMutation({
    mutationFn: () =>
      holdSale({
        clientSaleId: cart.clientSaleId,
        registerId: activeShift?.registerId ?? "",
        shiftId: activeShift?.id ?? "",
        lines: toSaleLines(cart),
      }),
    onSuccess: () => {
      setCart(createCart());
      setCashReceived("");
      setClientErrors([]);
      checkout.reset();
      void queryClient.invalidateQueries({ queryKey: ["held-sales"] });
    },
  });

  const stockByProduct = useMemo(() => {
    const map = new Map<string, string>();
    for (const level of stock.data?.items ?? []) {
      map.set(
        `${level.productId}:${level.variantId ?? "base"}`,
        new Decimal(map.get(`${level.productId}:${level.variantId ?? "base"}`) ?? "0")
          .plus(level.qtyOnHand)
          .toString(),
      );
      map.set(
        level.productId,
        new Decimal(map.get(level.productId) ?? "0").plus(level.qtyOnHand).toString(),
      );
    }
    return map;
  }, [stock.data]);

  const addProduct = useCallback((product: CartProduct) => {
    setCart((current) => cartReducer(current, scanProduct(product)));
    setClientErrors((current) => (current.length ? [] : current));
    setStockIssues((current) => (current.size ? new Map() : current));
    setUnknownBarcode((current) => (current === null ? current : null));
  }, []);

  const onBarcode = useCallback(
    async (barcode: string) => {
      try {
        const listResultIsRecent = Date.now() - products.dataUpdatedAt < 30_000;
        const listedProduct = listResultIsRecent
          ? products.data?.items.find(
              (item) =>
                item.barcode === barcode ||
                item.variants.some((variant) => variant.barcode === barcode),
            )
          : undefined;
        const product = listedProduct ?? (await fetchProductByBarcode(barcode));
        const variant = product.variants.find((item) => item.barcode === barcode);
        const productName = variant
          ? `${product.name} · ${
              Object.entries(variant.attributeValues)
                .map(([name, value]) => `${name}: ${value}`)
                .join(" · ") ||
              variant.sku ||
              "Variant"
            }`
          : product.name;
        const resolvedBarcode = variant?.barcode ?? product.barcode;
        addProduct({
          productId: product.id,
          ...(variant
            ? {
                variantId: variant.id,
                variantLabel: productName.slice(product.name.length + 3),
              }
            : {}),
          productName,
          ...(resolvedBarcode ? { barcode: resolvedBarcode } : {}),
          allowFractional: product.allowFractional,
          catalogUnitPrice: variant?.sellingPrice ?? product.sellingPrice,
          ...(product.taxTreatmentCode
            ? { taxTreatmentCode: product.taxTreatmentCode }
            : {}),
          status: product.status,
        });
      } catch (error) {
        if (isProblemError(error) && error.problem.kind === "notFound") {
          setUnknownBarcode(barcode);
          return;
        }
        throw error;
      }
    },
    [addProduct, products.data, products.dataUpdatedAt],
  );
  const handleBarcodeScan = useCallback(
    (barcode: string) => {
      void onBarcode(barcode);
    },
    [onBarcode],
  );

  // Use isLoading (pending+fetching), not isPending alone: disabled or idle
  // queries report isPending without data and would unmount the register/shift
  // forms mid-typing (Firefox Playwright detach/stability flakes).
  if (locations.isLoading || (isOnline && products.isLoading)) {
    return <LoadingState label="Loading the sales workspace" />;
  }
  if (locations.isError) return <ProblemSummary problem={toProblem(locations.error)} />;
  if (locationId === "") {
    return (
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Sell</h1>
        <PosPrerequisiteWizard
          hasLocation={false}
          hasRegister={false}
          hasOpenShift={false}
        />
      </section>
    );
  }

  function startNewSale() {
    setCart(createCart());
    setCashReceived("");
    setSale(null);
    setProvisional(null);
    setPanel("sell");
    guard.current.reset();
    checkout.reset();
    setClientErrors([]);
    setStockIssues(new Map());
  }

  function takePayment() {
    const errors = cartErrors(cart);
    if (cashReceived.trim() === "") {
      errors.push("Enter the cash received from the customer.");
    } else if (
      !salePaymentInputSchema.safeParse({ tender: "Cash", amount: cashReceived })
        .success
    ) {
      errors.push(
        "Enter a cash amount greater than zero using numbers, such as 25.00.",
      );
    } else if (cart.heldSaleId && cashDifference?.kind === "remaining") {
      errors.push("Cash received is less than the held sale total.");
    }
    if (errors.length > 0) {
      setClientErrors(errors);
      return;
    }
    setClientErrors([]);
    checkout.mutate();
  }

  const problem =
    checkout.error instanceof StockValidationError ? null : toProblem(checkout.error);
  const offlineCheckoutMessage =
    !isOnline && checkout.error instanceof Error && !isProblemError(checkout.error)
      ? checkout.error.message
      : null;
  const cashError =
    fieldError(problem, "Payments[0].Amount", "payments.0.amount", "payments") ??
    clientErrors.find((message) => /cash (received|amount)/i.test(message));
  const registerId = activeShift?.registerId ?? registers.data?.[0]?.id ?? "";
  const tenantId = session?.tenantId ?? "";
  const preview = previewSale(cart, taxTreatments.data, isOnline);
  const cashDifference = paymentDifference(preview.grandTotal, cashReceived);

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      <div className="flex flex-1 flex-col gap-4">
        <h1 className="text-2xl font-semibold">Sell</h1>
        <HardwareScanner onScan={handleBarcodeScan} />

        {panel === "receipt" && sale ? (
          <>
            <ReceiptView
              sale={sale}
              onNewSale={startNewSale}
              onViewHistory={() => {
                setPanel("history");
              }}
            />
            {isOnline && activeShift ? (
              <AfterSalePanel
                compact
                initialSale={sale}
                registerId={registerId}
                shiftId={activeShift.id}
                products={products.data?.items ?? []}
              />
            ) : null}
          </>
        ) : null}

        {panel === "provisional" && provisional ? (
          <section className="flex flex-col gap-3">
            <OfflineProvisionalReceipt
              clientSaleId={provisional.clientSaleId}
              registerId={registerId}
              occurredAt={provisional.receipt.createdAt}
              lines={provisional.cart.lines.map((line) => ({
                name: line.name,
                qty: line.qty,
                lineTotal: line.lineTotal,
              }))}
              grandTotal={provisional.cart.grandTotal}
              qrPayload={provisional.receipt.qrPayload}
            />
            <Button type="button" onClick={startNewSale}>
              Start a new sale
            </Button>
          </section>
        ) : null}

        {panel === "history" ? (
          <section className="flex flex-col gap-3">
            <SaleHistory filters={{ locationId }} />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPanel(sale ? "receipt" : provisional ? "provisional" : "sell");
              }}
            >
              Back to the till
            </Button>
          </section>
        ) : null}

        {panel === "sell" ? (
          registers.isLoading || (canSell && isOnline && openShiftsPending) ? (
            <LoadingState label="Loading registers and open shifts" />
          ) : (registers.data ?? []).length === 0 ? (
            <>
              <PosPrerequisiteWizard
                hasLocation
                hasRegister={false}
                hasOpenShift={false}
              />
              <RegisterForm
                locationId={locationId}
                onCreated={(created) => {
                  queryClient.setQueryData<RegisterRecord[]>(
                    ["registers", "all"],
                    (current = []) => [
                      ...current.filter((register) => register.id !== created.id),
                      created,
                    ],
                  );
                  void registers.refetch();
                }}
              />
            </>
          ) : !activeShift ? (
            <div className="flex flex-col gap-6">
              <PosPrerequisiteWizard hasLocation hasRegister hasOpenShift={false} />
              {openShiftsError ? (
                <ProblemSummary problem={toProblem(openShiftsLoadError)} />
              ) : null}
              {resumableEntries.length > 0 ? (
                <section
                  className="flex flex-col gap-3 rounded-md border p-4"
                  aria-label="Resume an open shift"
                >
                  <h2 className="text-lg font-semibold">Resume an open shift</h2>
                  <p className="text-sm text-muted-foreground">
                    A shift is already open. Resume it to keep selling, or open a new
                    shift below if you have another register.
                  </p>
                  <ul className="flex flex-col gap-2">
                    {resumableEntries.map((entry) => (
                      <li key={entry.shift.id}>
                        <Button
                          type="button"
                          onClick={() => {
                            setShift(entry.shift);
                          }}
                        >
                          Resume shift on {entry.registerName}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <OpenShift registers={registers.data ?? []} onOpened={onShiftOpened} />
            </div>
          ) : (
            <Tabs defaultValue="sell">
              <TabsList>
                <TabsTrigger value="sell">Sell</TabsTrigger>
                <TabsTrigger value="returns" disabled={!isOnline}>
                  Returns
                </TabsTrigger>
              </TabsList>
              <TabsContent value="sell">
                <section className="flex flex-col gap-4">
                  <RegisterPinUnlock registerId={registerId} shiftId={activeShift.id} />
                  {!isOnline ? (
                    <p className="text-sm text-muted-foreground" role="status">
                      Offline mode: live-only actions stay disabled. Eligible cash and
                      local tenders queue for sync.
                    </p>
                  ) : null}
                  {clientErrors.length > 0 ? (
                    <ProblemSummary
                      key={clientErrors.join("|")}
                      messages={clientErrors}
                      title="Check the sale"
                    />
                  ) : null}
                  {offlineCheckoutMessage ? (
                    <ProblemSummary
                      title="Offline sale needs attention"
                      messages={[offlineCheckoutMessage]}
                    />
                  ) : problem ? (
                    <ProblemSummary problem={problem} />
                  ) : null}
                  {toProblem(hold.error) ? (
                    <ProblemSummary problem={toProblem(hold.error)} />
                  ) : null}

                  <CameraScanner onScan={handleBarcodeScan} />
                  {isOnline ? (
                    <ProductSearch onAdd={addProduct} />
                  ) : (
                    <p className="text-sm text-muted-foreground" role="status">
                      Live product search is unavailable offline. Use the prepared
                      register catalogue or barcode scan.
                    </p>
                  )}
                  <FavouritesGrid
                    registerId={registerId}
                    products={products.data?.items ?? []}
                    onAdd={addProduct}
                  />
                  {unknownBarcode ? (
                    <UnknownBarcode
                      barcode={unknownBarcode}
                      onCreated={addProduct}
                      onDismiss={() => {
                        setUnknownBarcode(null);
                      }}
                    />
                  ) : null}

                  <ul className="flex min-h-32 flex-col gap-3">
                    {cart.lines.map((line, index) => (
                      <li
                        key={`${line.productId}:${line.variantId ?? "base"}`}
                        className="rounded-md border p-3"
                      >
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-medium">{line.productName}</h3>
                            <p className="text-sm text-muted-foreground">
                              {formatGhanaMoney(line.catalogUnitPrice)} each
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            aria-label={`Remove ${line.productName}`}
                            onClick={() => {
                              setClientErrors([]);
                              setStockIssues(new Map());
                              setCart((current) =>
                                cartReducer(
                                  current,
                                  removeLine(line.productId, line.variantId),
                                ),
                              );
                            }}
                          >
                            Remove
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <TextField
                            label="Quantity"
                            aria-label={`Quantity for ${line.productName}`}
                            inputMode="decimal"
                            value={line.qty}
                            error={
                              fieldError(
                                problem,
                                `Lines[${String(index)}].Qty`,
                                `lines.${String(index)}.qty`,
                              ) ??
                              clientErrors.find(
                                (message) =>
                                  message.startsWith(`${line.productName}:`) &&
                                  !message.toLowerCase().includes("discount"),
                              ) ??
                              stockIssues.get(
                                `${line.productId}:${line.variantId ?? "base"}`,
                              )
                            }
                            onChange={(event) => {
                              const value = event.target.value;
                              setClientErrors([]);
                              setStockIssues(new Map());
                              checkout.reset();
                              setCart((current) =>
                                cartReducer(
                                  current,
                                  setQuantity(line.productId, value, line.variantId),
                                ),
                              );
                            }}
                          />
                          <TextField
                            label="Discount (%)"
                            aria-label={`Discount (%) for ${line.productName}`}
                            inputMode="decimal"
                            value={discountPercentForLine(line)}
                            hint={
                              line.lineDiscount !== "0"
                                ? `${formatGhanaMoney(line.lineDiscount)} off this line`
                                : "Enter 5 for 5% off this line."
                            }
                            error={
                              fieldError(
                                problem,
                                `Lines[${String(index)}].LineDiscount`,
                                `lines.${String(index)}.lineDiscount`,
                              ) ??
                              clientErrors.find(
                                (message) =>
                                  message.startsWith(`${line.productName}:`) &&
                                  message.toLowerCase().includes("discount"),
                              )
                            }
                            onChange={(event) => {
                              const value = event.target.value;
                              setClientErrors([]);
                              checkout.reset();
                              setCart((current) =>
                                cartReducer(
                                  current,
                                  setDiscountPercent(
                                    line.productId,
                                    value,
                                    line.variantId,
                                  ),
                                ),
                              );
                            }}
                          />
                          <TextField
                            label="Note"
                            aria-label={`Note for ${line.productName}`}
                            value={line.note}
                            onChange={(event) => {
                              const value = event.target.value;
                              setCart((current) =>
                                cartReducer(
                                  current,
                                  setNote(line.productId, value, line.variantId),
                                ),
                              );
                            }}
                          />
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3 text-sm">
                          <span>Line total</span>
                          <strong>
                            {preview.lines[index]?.total == null
                              ? "—"
                              : formatGhanaMoney(preview.lines[index].total)}
                          </strong>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {cart.lines.length > 0 ? (
                    <section
                      className="rounded-lg border bg-background p-4"
                      aria-label="Sale summary"
                    >
                      <h2 className="mb-3 font-semibold">Sale summary</h2>
                      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm [&_dd]:text-right">
                        <dt>Items subtotal</dt>
                        <dd>
                          {preview.subtotal === null
                            ? "—"
                            : formatGhanaMoney(preview.subtotal)}
                        </dd>
                        <dt>Discounts</dt>
                        <dd>
                          {preview.discountTotal === null
                            ? "—"
                            : `−${formatGhanaMoney(preview.discountTotal)}`}
                        </dd>
                        {preview.taxes.map((tax) => (
                          <div className="contents" key={tax.name}>
                            <dt>{tax.name}</dt>
                            <dd>{formatGhanaMoney(tax.amount)}</dd>
                          </div>
                        ))}
                        <dt>Tax and levies</dt>
                        <dd>
                          {preview.taxTotal === null
                            ? "—"
                            : formatGhanaMoney(preview.taxTotal)}
                        </dd>
                        <dt>Other fees</dt>
                        <dd>{formatGhanaMoney("0")}</dd>
                        <dt className="border-t pt-3 text-base font-semibold">
                          Total payable
                        </dt>
                        <dd className="border-t pt-3 text-base font-semibold">
                          {preview.grandTotal === null
                            ? "—"
                            : formatGhanaMoney(preview.grandTotal)}
                        </dd>
                      </dl>
                      <p className="mt-3 text-xs text-muted-foreground">
                        {preview.provisional
                          ? "Offline provisional amount; tax and final total are confirmed on sync."
                          : cart.heldSaleId && cart.quote
                            ? "Held sale totals from InventoryX. The final receipt confirms the amount."
                            : "Estimate from current catalog prices and tax rates. The final receipt confirms the total."}
                      </p>
                      {preview.grandTotal === null ? (
                        <p className="mt-2 text-sm text-muted-foreground" role="status">
                          {taxTreatments.isError
                            ? "Could not load tax rates. Check your connection and reload this page."
                            : taxTreatments.isFetching
                              ? "Loading tax rates to calculate the amount due…"
                              : "Enter a valid quantity for every item to see the amount due."}
                        </p>
                      ) : null}
                    </section>
                  ) : null}

                  <TextField
                    label="Cash received"
                    inputMode="decimal"
                    error={cashError}
                    hint="Enter the cash the customer gives you."
                    value={cashReceived}
                    onChange={(event) => {
                      setCashReceived(event.target.value);
                      setClientErrors([]);
                      checkout.reset();
                    }}
                  />
                  {cashReceived && cashDifference ? (
                    <div
                      className="flex items-center justify-between rounded-lg border bg-background p-4"
                      role="status"
                    >
                      <span className="font-medium">
                        {cashDifference.kind === "change"
                          ? "Change to give"
                          : "Still to pay"}
                      </span>
                      <strong className="text-lg">
                        {formatGhanaMoney(cashDifference.amount)}
                      </strong>
                    </div>
                  ) : null}
                  <span className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={checkout.isPending}
                      aria-busy={checkout.isPending}
                      onClick={takePayment}
                    >
                      {checkout.isPending
                        ? "Taking payment…"
                        : isOnline
                          ? "Take cash payment"
                          : "Complete offline cash sale"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!isOnline}
                      title={
                        isOnline
                          ? undefined
                          : "Holding a sale requires a live connection."
                      }
                      onClick={() => {
                        hold.mutate();
                      }}
                    >
                      Hold this sale
                    </Button>
                  </span>

                  <PaymentPanel
                    cart={cart}
                    previewTotal={preview.grandTotal}
                    registerId={registerId}
                    shiftId={activeShift.id}
                    tenantId={tenantId}
                    isOnline={isOnline}
                    onValidateStock={validateOnlineStock}
                    onPaymentInteraction={() => {
                      setClientErrors([]);
                      checkout.reset();
                    }}
                    onCartChange={setCart}
                    onCompleted={onCompleted}
                    onProvisionalCompleted={onProvisionalCompleted}
                  />
                  <HeldSalesPanel
                    products={products.data?.items ?? []}
                    stockByProduct={stockByProduct}
                    hasCurrentCart={cart.lines.length > 0}
                    onRecall={(heldSale) => {
                      setCart((current) => ({
                        ...current,
                        heldSaleId: heldSale.id,
                        quote: heldSale,
                        clientSaleId: heldSale.clientSaleId,
                        lines: heldSale.lines.map((line) => {
                          const recalled = {
                            heldLineId: line.id,
                            productId: line.productId,
                            ...(line.variantId ? { variantId: line.variantId } : {}),
                            productName: line.productName,
                            allowFractional: true,
                            catalogUnitPrice: line.unitPrice,
                            status: "Active",
                            qty: line.qty,
                            lineDiscount: line.lineDiscount,
                            note: line.note ?? "",
                          };
                          return {
                            ...recalled,
                            discountPercent: discountPercentForLine(recalled),
                          };
                        }),
                      }));
                    }}
                  />
                </section>
              </TabsContent>
              <TabsContent value="returns">
                {isOnline ? (
                  <AfterSalePanel
                    registerId={registerId}
                    shiftId={activeShift.id}
                    products={products.data?.items ?? []}
                  />
                ) : (
                  <p role="status">
                    Returns, exchanges, voids, and on-account charging are live-only and
                    unavailable while offline.
                  </p>
                )}
              </TabsContent>
            </Tabs>
          )
        ) : null}
      </div>

      <aside className="flex w-full flex-col gap-2 lg:w-72" aria-label="Stock on hand">
        <h2 className="text-lg font-semibold">Stock on hand</h2>
        <p className="text-sm text-muted-foreground">
          {isOnline
            ? "Showing stock at this location."
            : "Connect to the internet to check stock here or at other locations."}
        </p>
        {!isOnline ? (
          <p className="text-sm text-muted-foreground" role="status">
            Offline sales use the stock saved on this register.
          </p>
        ) : stock.isLoading ? (
          <LoadingState label="Loading stock" />
        ) : (
          <ul className="flex flex-col gap-1">
            {(products.data?.items ?? []).map((product) => (
              <li key={product.id}>
                {product.name}: {stockByProduct.get(product.id) ?? "0"} on hand
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
