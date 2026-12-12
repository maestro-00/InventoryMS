import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../shared/test/msw/server";
import { GoodsReceiptForm } from "./goods-receipt";
import { sessionManager } from "../../../shared/auth/session-manager";
import { ownerSession } from "../../../../tests/fixtures/provider/session";
import type { PurchaseOrderRecord } from "../api/purchasing-api";

const order: PurchaseOrderRecord = {
  etag: '"order-1"',
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  supplierId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  deliverToLocationId: "55555555-5555-4555-8555-555555555555",
  status: "Sent",
  origin: "Manual",
  originReferenceId: null,
  requiredBy: null,
  notes: null,
  total: "120.00",
  lines: [
    {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      productId: "44444444-4444-4444-8444-444444444444",
      variantId: null,
      description: "Sugar",
      orderedQty: "20",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "6.00",
    },
  ],
};

describe("goods receipt form", () => {
  beforeEach(() => {
    sessionStorage.clear();
    server.use(
      http.get("*/api/v1/purchase-orders/:id", () =>
        HttpResponse.json({
          ...order,
          version: "order-1",
          supplierName: "Supplier",
          locationName: "Shop",
          lines: order.lines.map((line) => ({
            ...line,
            outstandingQty: line.orderedQty,
            lineTotal: "120",
          })),
          history: [],
          allowedActions: ["receive"],
          receipts: [],
          invoices: [],
        }),
      ),
    );
  });
  it("records a batched receipt with expiry", async () => {
    const user = userEvent.setup();
    const onReceived = vi.fn();
    sessionManager.setSession({
      ...ownerSession,
      locationScope: [...ownerSession.locationScope],
      accessToken: "access",
      refreshToken: "refresh",
    });
    server.use(
      http.post("*/api/v2/purchase-orders/:id/receipts", async ({ request }) => {
        const body = (await request.json()) as {
          lines: Array<{ batchNumber?: string; expiresAt?: string }>;
        };
        expect(body.lines[0]?.batchNumber).toBe("BATCH-9");
        expect(body.lines[0]?.expiresAt).toBe("2027-01-01");
        return HttpResponse.json({
          operationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          version: "order-2",
          result: {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            receiptNumber: "GR-9",
            purchaseOrderId: order.id,
            locationId: order.deliverToLocationId,
            purchaseOrderStatus: "PartiallyReceived",
            lines: [],
          },
        });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GoodsReceiptForm
          order={order}
          locationId={order.deliverToLocationId}
          onReceived={onReceived}
        />
      </QueryClientProvider>,
    );
    await user.type(screen.getByLabelText(/batch number/i), "BATCH-9");
    await user.type(screen.getByLabelText(/expiry/i), "2027-01-01");
    await user.click(screen.getByRole("button", { name: /record receipt/i }));
    await vi.waitFor(() => {
      expect(onReceived).toHaveBeenCalledWith(
        "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        "PartiallyReceived",
        "order-2",
        expect.any(Array),
      );
    });
  });

  it("submits every order line with its own damaged quantity and batch", async () => {
    const user = userEvent.setup();
    const onReceived = vi.fn();
    const secondLine = {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccd",
      productId: "44444444-4444-4444-8444-444444444445",
      variantId: null,
      description: "Rice",
      orderedQty: "3",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "4.00",
    };
    const multiLineOrder = { ...order, lines: [...order.lines, secondLine] };
    sessionManager.setSession({
      ...ownerSession,
      locationScope: [...ownerSession.locationScope],
      accessToken: "access",
      refreshToken: "refresh",
    });
    server.use(
      http.post("*/api/v2/purchase-orders/:id/receipts", async ({ request }) => {
        const body = (await request.json()) as {
          lines: Array<{
            purchaseOrderLineId: string;
            qtyReceived: number;
            qtyDamaged: number;
            batchNumber?: string;
          }>;
        };
        expect(body.lines).toHaveLength(2);
        expect(body.lines.map((line) => line.purchaseOrderLineId)).toEqual(
          multiLineOrder.lines.map((line) => line.id),
        );
        expect(body.lines.map((line) => [line.qtyReceived, line.qtyDamaged])).toEqual([
          [4, 0],
          [2, 1],
        ]);
        expect(body.lines.map((line) => line.batchNumber)).toEqual([
          "BATCH-SUGAR",
          "BATCH-RICE",
        ]);
        return HttpResponse.json({
          operationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          version: "order-2",
          result: {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            receiptNumber: "GR-MULTI",
            purchaseOrderId: order.id,
            locationId: order.deliverToLocationId,
            purchaseOrderStatus: "PartiallyReceived",
            lines: [],
          },
        });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GoodsReceiptForm
          order={multiLineOrder}
          locationId={order.deliverToLocationId}
          onReceived={onReceived}
        />
      </QueryClientProvider>,
    );

    const quantities = screen.getAllByLabelText(/quantity received \(saleable\)/i);
    const [quantitiesFirst, quantitiesSecond] = quantities;
    if (!quantitiesFirst || !quantitiesSecond)
      throw new Error("Expected both receipt line controls: quantities");
    await user.clear(quantitiesFirst);
    await user.type(quantitiesFirst, "4");
    await user.clear(quantitiesSecond);
    await user.type(quantitiesSecond, "2");
    const damages = screen.getAllByLabelText(/quantity damaged/i);
    const [damagesFirst, damagesSecond] = damages;
    if (!damagesFirst || !damagesSecond)
      throw new Error("Expected both receipt line controls: damages");
    await user.clear(damagesSecond);
    await user.type(damagesSecond, "1");
    const batches = screen.getAllByLabelText(/batch number/i);
    const [batchesFirst, batchesSecond] = batches;
    if (!batchesFirst || !batchesSecond)
      throw new Error("Expected both receipt line controls: batches");
    await user.type(batchesFirst, "BATCH-SUGAR");
    await user.type(batchesSecond, "BATCH-RICE");
    const expiries = screen.getAllByLabelText(/expiry date/i);
    const [expiriesFirst, expiriesSecond] = expiries;
    if (!expiriesFirst || !expiriesSecond)
      throw new Error("Expected both receipt line controls: expiries");
    await user.type(expiriesFirst, "2027-01-01");
    await user.type(expiriesSecond, "2027-01-01");
    await user.click(screen.getByRole("button", { name: /record receipt/i }));

    await vi.waitFor(() => {
      expect(onReceived).toHaveBeenCalledWith(
        "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        "PartiallyReceived",
        "order-2",
        expect.any(Array),
      );
    });
  });

  it("renders empty state when the order has no lines", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GoodsReceiptForm
          order={{ ...order, lines: [] }}
          locationId={order.deliverToLocationId}
          requireExpiry={false}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/select an order with lines/i)).toBeInTheDocument();
  });
});
