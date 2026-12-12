import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../shared/test/msw/server";
import { renderWithProviders } from "../../shared/test/render";
import { renderWithRouter } from "../../shared/test/render-router";
import { selectRadixOption } from "../../shared/test/select-radix";
import { ownerSessionRecord } from "../../shared/test/render";
import { sessionManager } from "../../shared/auth/session-manager";
import { SessionDraftStore } from "../../shared/forms/session-draft-store";
import * as us1 from "../../../tests/fixtures/provider/us1";
import { PurchasingPage } from "../../routes/_authenticated/purchasing/index";
import { SupplierMaintenance } from "./suppliers/supplier-list";
import { PurchaseOrderWorkspace } from "./orders/purchase-order-list";
import { GoodsReceiptForm } from "./receipts/goods-receipt";
import { CloseShortForm } from "./orders/close-short";
import { SupplierInvoiceForm } from "./invoices/supplier-invoice-form";
import { LandedCostForm } from "./landed-costs/landed-cost-form";
import { CreateOrdersFromReorder } from "./reorder/create-orders";
import type { PurchaseOrderRecord } from "./api/purchasing-api";

const SUPPLIER_ID = "44444444-4444-4444-8444-444444444401";
const ORDER_ID = "55555555-5555-4555-8555-555555555555";
const LINE_ID = "66666666-6666-4666-8666-666666666666";
const RECEIPT_ID = "77777777-7777-4777-8777-777777777777";

beforeEach(() => {
  sessionManager.signOut();
  new SessionDraftStore(sessionStorage).clearIdentityScope({
    userId: ownerSessionRecord.userId,
    tenantId: ownerSessionRecord.tenantId,
  });
  sessionStorage.clear();
  sessionManager.setSession(ownerSessionRecord);
});

const draftOrder = (): PurchaseOrderRecord => ({
  id: ORDER_ID,
  supplierId: SUPPLIER_ID,
  deliverToLocationId: us1.LOCATION_ID,
  status: "Draft",
  etag: '"order-version-1"',
  origin: "Manual",
  originReferenceId: null,
  requiredBy: null,
  notes: null,
  total: "120.00",
  lines: [
    {
      id: LINE_ID,
      productId: us1.PRODUCT_ID,
      variantId: null,
      description: "Sugar 1kg",
      orderedQty: "20",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "6.00",
    },
  ],
});

describe("purchasing page tabs", () => {
  it("exposes suppliers, orders, receive, and costs tabs", async () => {
    const user = userEvent.setup();
    renderWithRouter(<PurchasingPage />);

    expect(
      await screen.findByRole("heading", { name: /^purchasing$/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^suppliers$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^orders$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^receive$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^costs$/i })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /^receive$/i }));
    expect(
      await screen.findByText(/select a purchase order from the orders tab/i),
    ).toBeInTheDocument();
  });
});

describe("purchasing suppliers", () => {
  it("creates a supplier and shows performance/history when selected", async () => {
    const user = userEvent.setup();
    let savedProductMapping = false;
    const suppliers = [
      { id: SUPPLIER_ID, name: "Tema Wholesale", email: null, phone: null },
    ];
    server.use(
      http.get("*/api/v1/suppliers", () => HttpResponse.json(suppliers)),
      http.post("*/api/v1/suppliers", async ({ request }) => {
        const body = (await request.json()) as { name: string };
        const created = {
          id: crypto.randomUUID(),
          name: body.name,
          email: null,
          phone: null,
        };
        suppliers.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
      http.get("*/api/v1/suppliers/:id/products", () =>
        HttpResponse.json([
          { productId: us1.PRODUCT_ID, supplierCode: "TW-SUG", lastPrice: 6 },
        ]),
      ),
      http.get("*/api/v1/products", () => HttpResponse.json(us1.pagedProducts)),
      http.get("*/api/v1/suppliers/:id/orders", () => HttpResponse.json([])),
      http.get("*/api/v1/suppliers/:id/performance", () =>
        HttpResponse.json({ onTimeRate: 0.92, fillRate: 0.97, averageLeadTimeDays: 3 }),
      ),
      http.put("*/api/v1/suppliers/:id/products", async ({ request }) => {
        const body = await request.json();
        expect(body).toEqual([
          { productId: us1.PRODUCT_ID, supplierCode: "TW-NEW", price: 7 },
        ]);
        savedProductMapping = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const first = renderWithProviders(<SupplierMaintenance />);
    await user.type(await screen.findByLabelText(/supplier name/i), "Accra Foods");
    expect(
      Object.keys(sessionStorage).some((key) =>
        key.includes(":supplier:new-supplier:"),
      ),
    ).toBe(true);
    first.unmount();
    renderWithProviders(<SupplierMaintenance />);
    expect(
      await screen.findByText(/recovered your unsaved supplier details/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/supplier name/i)).toHaveValue("Accra Foods");
    await user.click(screen.getByRole("button", { name: /save supplier/i }));
    expect(
      await screen.findByRole("button", { name: /accra foods/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /tema wholesale/i }));
    expect(await screen.findByText(/on-time 0.92/i)).toBeInTheDocument();
    expect(screen.getByText(/tw-sug/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/catalog product/i), us1.PRODUCT_ID);
    expect(screen.getByLabelText(/catalog product/i)).toHaveValue(us1.PRODUCT_ID);
    await user.type(screen.getByLabelText(/supplier product code/i), "TW-NEW");
    await user.clear(screen.getByLabelText(/supplier unit price/i));
    await user.type(screen.getByLabelText(/supplier unit price/i), "7");
    expect(
      Object.keys(sessionStorage).some((key) =>
        key.includes(":supplierProductMapping:"),
      ),
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: /save supplier product/i }));
    await waitFor(() => {
      expect(savedProductMapping).toBe(true);
    });
    expect(
      Object.keys(sessionStorage).some((key) =>
        key.includes(":supplierProductMapping:"),
      ),
    ).toBe(false);
    expect(
      Object.keys(sessionStorage).some((key) =>
        key.includes(":supplier:new-supplier:"),
      ),
    ).toBe(false);
  });
});

describe("purchasing orders and receipts", () => {
  it("recovers all receipt lines and batch fields within the same session", async () => {
    const user = userEvent.setup();
    const order = draftOrder();
    order.status = "Sent";
    order.lines.push({
      id: "66666666-6666-4666-8666-666666666667",
      productId: "88888888-8888-4888-8888-888888888888",
      variantId: null,
      description: "Rice 1kg",
      orderedQty: "12",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "4.00",
    });
    const first = renderWithProviders(
      <GoodsReceiptForm order={order} locationId={us1.LOCATION_ID} />,
    );
    await user.clear(screen.getByLabelText(/quantity received.*sugar/i));
    await user.type(screen.getByLabelText(/quantity received.*sugar/i), "10");
    await user.clear(screen.getByLabelText(/quantity damaged.*rice/i));
    await user.type(screen.getByLabelText(/quantity damaged.*rice/i), "2");
    await user.type(screen.getByLabelText(/batch number.*rice/i), "RICE-LOT-2");
    await user.type(screen.getByLabelText(/expiry date.*rice/i), "2027-01-01");
    first.unmount();

    renderWithProviders(
      <GoodsReceiptForm order={order} locationId={us1.LOCATION_ID} />,
    );
    expect(
      await screen.findByText(/recovered your unsaved receipt quantities/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/quantity received.*sugar/i)).toHaveValue("10");
    expect(screen.getByLabelText(/quantity damaged.*rice/i)).toHaveValue("2");
    expect(screen.getByLabelText(/batch number.*rice/i)).toHaveValue("RICE-LOT-2");
    expect(screen.getByLabelText(/expiry date.*rice/i)).toHaveValue("2027-01-01");
  });

  it("reuses the original receipt request key after an uncertain response", async () => {
    const user = userEvent.setup();
    const keys: string[] = [];
    let attempts = 0;
    server.use(
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          id: ORDER_ID,
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          deliverToLocationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          status: "Draft",
          origin: "Manual",
          originReferenceId: null,
          requiredBy: null,
          notes: null,
          total: "120.00",
          version: "order-version-1",
          lines: [
            { ...draftOrder().lines[0], outstandingQty: "20", lineTotal: "120.00" },
          ],
          history: [],
          allowedActions: [],
          receipts: [],
          invoices: [],
        }),
      ),
    );
    server.use(
      http.post("*/api/v2/purchase-orders/:id/receipts", ({ request }) => {
        attempts += 1;
        keys.push(request.headers.get("Idempotency-Key") ?? "");
        if (attempts === 1)
          return HttpResponse.json(
            { title: "Temporary provider failure" },
            { status: 503 },
          );
        return HttpResponse.json({
          result: {
            id: RECEIPT_ID,
            receiptNumber: "GR-RETRY",
            purchaseOrderId: ORDER_ID,
            locationId: us1.LOCATION_ID,
            purchaseOrderStatus: "PartiallyReceived",
            lines: [],
          },
          version: "order-version-2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        });
      }),
    );
    const first = renderWithProviders(
      <GoodsReceiptForm
        order={draftOrder()}
        locationId={us1.LOCATION_ID}
        requireExpiry={false}
      />,
    );
    await user.type(screen.getByLabelText(/batch number/i), "BATCH-RETRY");
    const submit = screen.getByRole("button", { name: /record receipt/i });
    await user.click(submit);
    await waitFor(() => {
      expect(attempts).toBe(1);
    });
    first.unmount();
    renderWithProviders(
      <GoodsReceiptForm
        order={draftOrder()}
        locationId={us1.LOCATION_ID}
        requireExpiry={false}
      />,
    );
    expect(
      await screen.findByText(/recovered your unsaved receipt quantities/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /record receipt/i }));
    expect(await screen.findByText(/receipt gr-retry/i)).toBeInTheDocument();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it("blocks a receipt when the saved purchase order version has changed", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    server.use(
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          id: ORDER_ID,
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          deliverToLocationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          status: "Sent",
          origin: "Manual",
          originReferenceId: null,
          requiredBy: null,
          notes: null,
          total: "120.00",
          version: "order-version-new",
          lines: [
            { ...draftOrder().lines[0], outstandingQty: "20", lineTotal: "120.00" },
          ],
          history: [],
          allowedActions: [],
          receipts: [],
          invoices: [],
        }),
      ),
      http.post("*/api/v2/purchase-orders/:id/receipts", () => {
        attempts += 1;
        return HttpResponse.json({});
      }),
    );
    renderWithProviders(
      <GoodsReceiptForm
        order={draftOrder()}
        locationId={us1.LOCATION_ID}
        requireExpiry={false}
      />,
    );
    await user.type(screen.getByLabelText(/batch number/i), "BATCH-STALE");
    await user.click(screen.getByRole("button", { name: /record receipt/i }));
    expect(
      await screen.findByText(/this order changed\. reload it/i),
    ).toBeInTheDocument();
    expect(attempts).toBe(0);
  });

  it("reuses the original close-short key after an uncertain response", async () => {
    const user = userEvent.setup();
    const keys: string[] = [];
    let attempts = 0;
    server.use(
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          id: ORDER_ID,
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          deliverToLocationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          status: "Sent",
          origin: "Manual",
          originReferenceId: null,
          requiredBy: null,
          notes: null,
          total: "120.00",
          version: "order-version-1",
          lines: [
            { ...draftOrder().lines[0], outstandingQty: "20", lineTotal: "120.00" },
          ],
          history: [],
          allowedActions: [],
          receipts: [],
          invoices: [],
        }),
      ),
    );
    server.use(
      http.post("*/api/v2/purchase-orders/:id/close-short", ({ request }) => {
        attempts += 1;
        keys.push(request.headers.get("Idempotency-Key") ?? "");
        if (attempts === 1)
          return HttpResponse.json(
            { title: "Temporary provider failure" },
            { status: 503 },
          );
        return HttpResponse.json({
          result: { ...draftOrder(), status: "ClosedShort" },
          version: "order-version-2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        });
      }),
    );
    const first = renderWithProviders(
      <CloseShortForm
        order={{ ...draftOrder(), status: "Sent" }}
        onClosed={() => undefined}
      />,
    );
    await user.type(
      screen.getByLabelText(/close-short reason/i),
      "Supplier confirmed no further stock",
    );
    await user.click(screen.getByRole("button", { name: /close short/i }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      /close 20 outstanding unit\(s\) across 1 line\(s\)/i,
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: /^close short$/i,
      }),
    );
    await waitFor(() => {
      expect(attempts).toBe(1);
    });
    first.unmount();
    renderWithProviders(
      <CloseShortForm
        order={{ ...draftOrder(), status: "Sent" }}
        onClosed={() => undefined}
      />,
    );
    expect(
      await screen.findByText(/recovered your close-short reason/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/close-short reason/i)).toHaveValue(
      "Supplier confirmed no further stock",
    );
    await user.click(screen.getByRole("button", { name: /close short/i }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: /^close short$/i,
      }),
    );
    await waitFor(() => {
      expect(attempts).toBe(2);
    });
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":closeRemaining:")),
    ).toBe(false);
  });

  it("restores supplier invoice inputs for the same order and does not cross order identity", async () => {
    const user = userEvent.setup();
    const form = (purchaseOrderId: string) => (
      <SupplierInvoiceForm
        supplierId={SUPPLIER_ID}
        purchaseOrderId={purchaseOrderId}
        productId={us1.PRODUCT_ID}
        orderedUnitCost="6.00"
        locationId={us1.LOCATION_ID}
        baseVersion='"order-version-1"'
        orderLines={[
          {
            productId: us1.PRODUCT_ID,
            description: "Sugar 1kg",
            orderedQty: "20",
            unitCost: "6.00",
          },
        ]}
      />
    );
    const draftOrderId = "55555555-5555-4555-8555-555555555557";
    const first = renderWithProviders(form(draftOrderId));
    await user.type(screen.getByLabelText(/invoice number/i), "INV-RECOVER");
    await user.clear(screen.getByLabelText(/Sugar 1kg invoice quantity/i));
    await user.type(screen.getByLabelText(/Sugar 1kg invoice quantity/i), "9");
    first.unmount();

    const restored = renderWithProviders(form(draftOrderId));
    expect(await screen.findByLabelText(/invoice number/i)).toHaveValue("INV-RECOVER");
    expect(screen.getByLabelText(/Sugar 1kg invoice quantity/i)).toHaveValue("9");
    expect(
      screen.getByRole("checkbox", { name: /match this invoice line/i }),
    ).toBeChecked();
    restored.unmount();

    renderWithProviders(form("55555555-5555-4555-8555-555555555556"));
    expect(await screen.findByLabelText(/invoice number/i)).toHaveValue("");
    expect(screen.getByLabelText(/Sugar 1kg invoice quantity/i)).toHaveValue("20");
  });

  it("submits only selected invoice lines after reviewing their variance", async () => {
    const user = userEvent.setup();
    const submissions: Array<{
      lines: Array<{ productId: string; qty: number; unitPrice: number }>;
    }> = [];
    server.use(
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          id: ORDER_ID,
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          deliverToLocationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          status: "Sent",
          origin: "Manual",
          originReferenceId: null,
          requiredBy: null,
          notes: null,
          total: "120.00",
          version: "order-version-1",
          lines: [
            { ...draftOrder().lines[0], outstandingQty: "20", lineTotal: "120.00" },
          ],
          history: [],
          allowedActions: [],
          receipts: [],
          invoices: [],
        }),
      ),
      http.post("*/api/v2/supplier-invoices", async ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"order-version-1"');
        expect(request.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/i);
        submissions.push(
          (await request.json()) as {
            lines: Array<{ productId: string; qty: number; unitPrice: number }>;
          },
        );
        return HttpResponse.json({
          result: {
            id: RECEIPT_ID,
            invoiceNumber: "INV-M",
            hasPriceVariance: true,
            lines: [
              {
                productId: us1.PRODUCT_ID,
                unitPrice: 6.5,
                orderedUnitCost: 6,
                hasVariance: true,
              },
            ],
          },
          version: "order-version-2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        });
      }),
    );
    renderWithProviders(
      <SupplierInvoiceForm
        supplierId={SUPPLIER_ID}
        purchaseOrderId={ORDER_ID}
        productId={us1.PRODUCT_ID}
        orderedUnitCost="6.00"
        baseVersion='"order-version-1"'
        orderLines={[
          {
            productId: us1.PRODUCT_ID,
            description: "Sugar 1kg",
            orderedQty: "20",
            unitCost: "6.00",
          },
          {
            productId: "88888888-8888-4888-8888-888888888888",
            description: "Rice 1kg",
            orderedQty: "12",
            unitCost: "4.00",
          },
        ]}
      />,
    );
    await user.type(screen.getByLabelText(/invoice number/i), "INV-M");
    await user.clear(screen.getByLabelText(/Rice 1kg invoice unit price/i));
    await user.type(screen.getByLabelText(/Rice 1kg invoice unit price/i), "5");
    const invoiceLineCheckbox = screen.getAllByRole("checkbox")[1];
    if (!invoiceLineCheckbox) throw new Error("Missing the invoice-line checkbox.");
    await user.click(invoiceLineCheckbox);
    expect(
      screen.getByRole("region", { name: /invoice variance review/i }),
    ).toHaveTextContent(/total price variance: 0\.00/i);
    await user.click(screen.getByRole("button", { name: /record invoice/i }));
    await waitFor(() => {
      expect(submissions[0]?.lines).toHaveLength(1);
    });
    expect(submissions[0]?.lines).toEqual([
      { productId: us1.PRODUCT_ID, qty: 20, unitPrice: 6 },
    ]);
  });

  it("creates a draft, submits for send, and records a partial receipt with batch lines", async () => {
    const user = userEvent.setup();
    let status = "Draft";
    let order = draftOrder();
    server.use(
      http.get("*/api/v1/purchase-orders", () =>
        HttpResponse.json({
          items: [{ ...order, status }],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
      http.post("*/api/v1/purchase-orders", () => {
        status = "Draft";
        order = draftOrder();
        return HttpResponse.json(order, { status: 201 });
      }),
      http.post("*/api/v1/purchase-orders/:id/submit", () => {
        status = "Sent";
        order = { ...order, status };
        return HttpResponse.json(order);
      }),
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          id: ORDER_ID,
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          deliverToLocationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          status: "Sent",
          origin: "Manual",
          originReferenceId: null,
          requiredBy: null,
          notes: null,
          total: "120.00",
          version: "order-version-1",
          lines: [{ ...order.lines[0], outstandingQty: "20", lineTotal: "120.00" }],
          history: [],
          allowedActions: [],
          receipts: [],
          invoices: [],
        }),
      ),
      http.post("*/api/v2/purchase-orders/:id/receipts", async ({ request }) => {
        const body = (await request.json()) as {
          lines: Array<{ qtyReceived: number; batchNumber?: string }>;
        };
        expect(request.headers.get("If-Match")).toBe('"order-version-1"');
        expect(request.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/i);
        expect(body.lines[0]?.batchNumber).toBe("BATCH-1");
        status = "PartiallyReceived";
        const firstLine = order.lines[0];
        if (!firstLine) throw new Error("expected purchase order line");
        order = {
          ...order,
          status,
          lines: [
            {
              ...firstLine,
              receivedQty: "10",
              damagedQty: "1",
            },
          ],
        };
        return HttpResponse.json({
          result: {
            id: RECEIPT_ID,
            receiptNumber: "GR-1",
            purchaseOrderId: ORDER_ID,
            locationId: us1.LOCATION_ID,
            purchaseOrderStatus: status,
            lines: [],
          },
          version: "order-version-2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        });
      }),
    );

    renderWithProviders(
      <PurchaseOrderWorkspace
        suppliers={[{ id: SUPPLIER_ID, name: "Tema Wholesale" }]}
        locations={[{ id: us1.LOCATION_ID, name: "Main Shop" }]}
        products={[{ id: us1.PRODUCT_ID, name: "Sugar 1kg" }]}
      />,
    );

    await user.click(
      await screen.findByRole("button", { name: /create draft purchase order/i }),
    );
    expect(await screen.findByText(/current status: draft/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^submit$/i }));
    await waitFor(() => {
      expect(screen.getByText(/current status: sent/i)).toBeInTheDocument();
    });

    renderWithProviders(
      <GoodsReceiptForm
        order={{ ...order, status: "Sent" }}
        locationId={us1.LOCATION_ID}
      />,
    );
    await user.clear(screen.getByLabelText(/quantity received/i));
    await user.type(screen.getByLabelText(/quantity received/i), "10");
    await user.clear(screen.getByLabelText(/quantity damaged/i));
    await user.type(screen.getByLabelText(/quantity damaged/i), "1");
    await user.type(screen.getByLabelText(/batch number/i), "BATCH-1");
    await user.type(screen.getByLabelText(/expiry date/i), "2027-01-01");
    await user.click(screen.getByRole("button", { name: /record receipt/i }));
    expect(await screen.findByText(/receipt gr-1/i)).toBeInTheDocument();
    expect(screen.getByText(/partiallyreceived/i)).toBeInTheDocument();
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":goodsReceipt:")),
    ).toBe(false);
  });

  it("flags invoice price variance and shows true cost after landed allocation", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          id: ORDER_ID,
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          deliverToLocationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          status: "Sent",
          origin: "Manual",
          originReferenceId: null,
          requiredBy: null,
          notes: null,
          total: "120.00",
          version: "order-version-1",
          lines: [
            { ...draftOrder().lines[0], outstandingQty: "20", lineTotal: "120.00" },
          ],
          history: [],
          allowedActions: [],
          receipts: [],
          invoices: [],
        }),
      ),
      http.post("*/api/v2/supplier-invoices", () =>
        HttpResponse.json({
          result: {
            id: crypto.randomUUID(),
            invoiceNumber: "INV-9",
            hasPriceVariance: true,
            lines: [
              {
                productId: us1.PRODUCT_ID,
                unitPrice: 6.5,
                orderedUnitCost: 6,
                hasVariance: true,
              },
            ],
          },
          version: "order-version-2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        }),
      ),
      http.get("*/api/v1/goods-receipts/:id", () =>
        HttpResponse.json({
          id: RECEIPT_ID,
          receiptNumber: "GR-1",
          purchaseOrderId: ORDER_ID,
          purchaseOrderNumber: "PO-1",
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          locationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          receivedAt: "2026-12-05T10:00:00Z",
          receivedBy: null,
          notes: null,
          version: "receipt-v1",
          invoices: [],
          lines: [
            {
              id: LINE_ID,
              purchaseOrderLineId: LINE_ID,
              productId: us1.PRODUCT_ID,
              productName: "Sugar 1kg",
              variantId: null,
              batchId: null,
              batchNumber: "BATCH-1",
              expiresAt: null,
              receivedQty: "20",
              damagedQty: "0",
              acceptedQty: "20",
              unitCost: "6.00",
            },
          ],
        }),
      ),
      http.post("*/api/v2/goods-receipts/:id/landed-costs", ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"receipt-v1"');
        expect(request.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/i);
        return HttpResponse.json({
          result: {
            goodsReceiptId: RECEIPT_ID,
            lines: [
              {
                goodsReceiptLineId: LINE_ID,
                productId: us1.PRODUCT_ID,
                allocatedAmount: 50,
                newUnitCost: 8.5,
              },
            ],
          },
          version: "receipt-v2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        });
      }),
    );

    renderWithProviders(
      <>
        <SupplierInvoiceForm
          supplierId={SUPPLIER_ID}
          purchaseOrderId={ORDER_ID}
          productId={us1.PRODUCT_ID}
          orderedUnitCost="6.00"
          baseVersion='"order-version-1"'
        />
        <LandedCostForm goodsReceiptId={RECEIPT_ID} />
      </>,
    );

    await user.type(screen.getByLabelText(/invoice number/i), "INV-9");
    await user.clear(screen.getByLabelText(/invoice unit price/i));
    await user.type(screen.getByLabelText(/invoice unit price/i), "6.5");
    await user.click(screen.getByRole("button", { name: /record invoice/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/price difference/i);

    expect(
      await screen.findByText(/review value-weighted allocation/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/allocated 50\.0000, new unit cost 8\.5000/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^allocate$/i }));
    expect(
      await screen.findByText(/new true cost 8\.5 \(allocated 50\)/i),
    ).toBeInTheDocument();
  });

  it("restores a landed-cost draft after remount and clears it after saving", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/goods-receipts/:id", () =>
        HttpResponse.json({
          id: RECEIPT_ID,
          receiptNumber: "GR-DRAFT",
          purchaseOrderId: ORDER_ID,
          purchaseOrderNumber: "PO-1",
          supplierId: SUPPLIER_ID,
          supplierName: "Tema Wholesale",
          locationId: us1.LOCATION_ID,
          locationName: "Main Shop",
          receivedAt: "2026-12-05T10:00:00Z",
          receivedBy: null,
          notes: null,
          version: "receipt-draft-v1",
          invoices: [],
          lines: [
            {
              id: LINE_ID,
              purchaseOrderLineId: LINE_ID,
              productId: us1.PRODUCT_ID,
              productName: "Sugar 1kg",
              variantId: null,
              batchId: null,
              batchNumber: "BATCH-1",
              expiresAt: null,
              receivedQty: "20",
              damagedQty: "0",
              acceptedQty: "20",
              unitCost: "6.00",
            },
          ],
        }),
      ),
      http.post("*/api/v2/goods-receipts/:id/landed-costs", () =>
        HttpResponse.json({
          result: {
            goodsReceiptId: RECEIPT_ID,
            lines: [
              {
                goodsReceiptLineId: LINE_ID,
                productId: us1.PRODUCT_ID,
                allocatedAmount: 12,
                newUnitCost: 6.6,
              },
            ],
          },
          version: "receipt-draft-v2",
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        }),
      ),
    );

    const first = renderWithProviders(<LandedCostForm goodsReceiptId={RECEIPT_ID} />);
    await selectRadixOption(user, screen.getByLabelText(/cost type/i), "Duty");
    await user.clear(await screen.findByLabelText(/total amount/i));
    await user.type(screen.getByLabelText(/total amount/i), "12");
    await user.type(screen.getByLabelText(/allocation notes/i), "Inbound freight");
    first.unmount();

    renderWithProviders(<LandedCostForm goodsReceiptId={RECEIPT_ID} />);
    expect(
      await screen.findByText(/recovered the cost type, amount, and notes/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/cost type/i)).toHaveTextContent("Duty");
    expect(screen.getByLabelText(/total amount/i)).toHaveValue("12");
    expect(screen.getByLabelText(/allocation notes/i)).toHaveValue("Inbound freight");
    await user.click(screen.getByRole("button", { name: /^allocate$/i }));
    expect(await screen.findByText(/new true cost 6\.6/i)).toBeInTheDocument();
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":landedCosts:")),
    ).toBe(false);
  });

  it("applies selected reorder suggestions into draft purchase orders", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/reorder/suggestions", () =>
        HttpResponse.json({
          items: [
            {
              productId: us1.PRODUCT_ID,
              productName: "Sugar 1kg",
              sku: "SUG-001",
              supplierId: SUPPLIER_ID,
              supplierName: "Tema Wholesale",
              currentStock: 2,
              reorderPoint: 5,
              suggestedQty: 20,
              leadTimeDays: 3,
              unitCost: 6,
            },
          ],
        }),
      ),
      http.post("*/api/v1/reorder/suggestions/apply", async ({ request }) => {
        const body = (await request.json()) as {
          selections: Array<{ productId: string }>;
        };
        expect(body.selections).toHaveLength(1);
        return HttpResponse.json([draftOrder()]);
      }),
    );

    renderWithProviders(
      <CreateOrdersFromReorder
        locations={[{ id: us1.LOCATION_ID, name: "Main Shop" }]}
      />,
    );
    const suggestion = await screen.findByText(/sugar 1kg via tema wholesale/i);
    const row = suggestion.closest("li");
    expect(row).toBeTruthy();
    await user.click(within(row as HTMLElement).getByRole("checkbox"));
    await user.click(
      screen.getByRole("button", { name: /create orders from selected suggestions/i }),
    );
    expect(await screen.findByText(/1 draft purchase order/i)).toBeInTheDocument();
  });

  it("keeps reorder creation unavailable when there are no suggestions", async () => {
    let applyCalls = 0;
    server.use(
      http.get("*/api/v1/reorder/suggestions", () => HttpResponse.json({ items: [] })),
      http.post("*/api/v1/reorder/suggestions/apply", () => {
        applyCalls += 1;
        return HttpResponse.json([]);
      }),
    );

    renderWithProviders(
      <CreateOrdersFromReorder
        locations={[{ id: us1.LOCATION_ID, name: "Main Shop" }]}
      />,
    );

    expect(
      await screen.findByText(/no reorder suggestions for this location/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create orders from selected suggestions/i }),
    ).toBeDisabled();
    expect(applyCalls).toBe(0);
  });
});
