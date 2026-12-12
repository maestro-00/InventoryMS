import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../../shared/test/msw/server";
import { ownerSessionRecord, renderWithProviders } from "../../../shared/test/render";
import { selectRadixOption } from "../../../shared/test/select-radix";
import { setActiveLocationId } from "../../../shared/location/active-location-store";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import * as us3 from "../../../../tests/fixtures/provider/us3";
import { AdjustmentForm } from "../adjustments/adjustment-form";
import { TransferWorkflow } from "../transfers/transfer-workflow";
import { CountWorkflow } from "../counts/count-workflow";

function countSummary(status = "Open", countedLines = 0) {
  return {
    id: us3.COUNT_ID,
    locationId: us1.LOCATION_ID,
    scope: "Spot",
    status,
    openedAt: "2026-12-05T10:00:00Z",
    totalLines: 1,
    countedLines,
    uncountedExamples: [],
    version: countedLines ? "count-2" : "count-1",
  };
}
function countPage(items: unknown[]) {
  return {
    items,
    page: 1,
    pageSize: 50,
    totalCount: items.length,
    totalPages: 1,
    hasNext: false,
    hasPrevious: false,
  };
}
function catalogHandlers() {
  return [
    http.get("*/api/v2/counts", () => HttpResponse.json(countPage([]))),
    http.get(`*/api/v2/counts/${us3.COUNT_ID}`, () =>
      HttpResponse.json(countSummary(), { headers: { ETag: '"count-1"' } }),
    ),
    http.get(`*/api/v2/counts/${us3.COUNT_ID}/lines`, () =>
      HttpResponse.json(
        countPage([
          {
            ...us3.openCount.lines[0],
            productName: "Sugar 1kg",
            barcode: "6001234567890",
          },
        ]),
      ),
    ),
    http.get("*/api/v1/locations", () =>
      HttpResponse.json([us1.locationRecord, us3.locationB]),
    ),
    http.get("*/api/v1/products", () => HttpResponse.json(us1.pagedProducts)),
    http.get("*/api/v2/stock/version", () =>
      HttpResponse.json({ version: "stock-v1" }, { headers: { ETag: '"stock-v1"' } }),
    ),
    http.get("*/api/v1/stock/adjustment-reasons", () =>
      HttpResponse.json(us3.adjustmentReasons),
    ),
  ];
}

describe("adjustment approval separation", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });
  it("pauses above-threshold adjustments and lets a manager approve", async () => {
    const user = userEvent.setup();
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/stock/adjustments", async ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"stock-v1"');
        expect(request.headers.get("Idempotency-Key")).toBeTruthy();
        const body: unknown = await request.json();
        expect(body, JSON.stringify(body)).toMatchObject({
          lines: [{ productId: us1.PRODUCT_ID, quantity: 50, direction: "Decrease" }],
        });
        return HttpResponse.json({
          result: { ...us3.pendingAdjustment, adjustmentId: us3.ADJUSTMENT_ID },
          stockVersion: "stock-v2",
        });
      }),
      http.post(`*/api/v1/stock/adjustments/${us3.ADJUSTMENT_ID}/approve`, () =>
        HttpResponse.json(us3.appliedAdjustment),
      ),
    );
    renderWithProviders(<AdjustmentForm />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.clear(screen.getByLabelText(/^quantity/i));
    await user.type(screen.getByLabelText(/^quantity/i), "50");
    await selectRadixOption(user, screen.getByLabelText(/^direction/i), "Decrease");
    await selectRadixOption(user, screen.getByLabelText(/^reason/i), "Damage");
    await user.click(screen.getByRole("button", { name: /submit adjustment/i }));
    expect(await screen.findByText(/pending approval/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /approve adjustment/i }));
    await waitFor(() => {
      expect(screen.queryByText(/pending approval/i)).not.toBeInTheDocument();
    });
  });

  it("surfaces a same-approver denial from InventoryX", async () => {
    const user = userEvent.setup();
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/stock/adjustments", async ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"stock-v1"');
        expect(request.headers.get("Idempotency-Key")).toBeTruthy();
        const body: unknown = await request.json();
        expect(body, JSON.stringify(body)).toMatchObject({
          lines: [{ productId: us1.PRODUCT_ID, quantity: 50, direction: "Decrease" }],
        });
        return HttpResponse.json({
          result: { ...us3.pendingAdjustment, adjustmentId: us3.ADJUSTMENT_ID },
          stockVersion: "stock-v2",
        });
      }),
      http.post(`*/api/v1/stock/adjustments/${us3.ADJUSTMENT_ID}/approve`, () =>
        HttpResponse.json(us3.sameApproverProblem, {
          status: 403,
          headers: { "Content-Type": "application/problem+json" },
        }),
      ),
    );
    renderWithProviders(<AdjustmentForm />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.clear(screen.getByLabelText(/^quantity/i));
    await user.type(screen.getByLabelText(/^quantity/i), "50");
    await selectRadixOption(user, screen.getByLabelText(/^direction/i), "Decrease");
    await selectRadixOption(user, screen.getByLabelText(/^reason/i), "Damage");
    await user.click(screen.getByRole("button", { name: /submit adjustment/i }));
    await user.click(
      await screen.findByRole("button", { name: /approve adjustment/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/different manager/i);
  });

  it("shows a directly applied adjustment without exposing approval actions", async () => {
    const user = userEvent.setup();
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/stock/adjustments", () =>
        HttpResponse.json({
          result: us3.appliedAdjustment,
          stockVersion: "stock-v2",
        }),
      ),
    );
    renderWithProviders(<AdjustmentForm />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.clear(screen.getByLabelText(/^quantity/i));
    await user.type(screen.getByLabelText(/^quantity/i), "1");
    await user.click(screen.getByRole("button", { name: /submit adjustment/i }));

    expect(await screen.findByText(/adjustment applied/i)).toBeInTheDocument();
    expect(screen.queryByText(/pending approval/i)).not.toBeInTheDocument();
  });

  it("lets a permitted reviewer reject a pending adjustment", async () => {
    const user = userEvent.setup();
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/stock/adjustments", () =>
        HttpResponse.json({
          result: { ...us3.pendingAdjustment, adjustmentId: us3.ADJUSTMENT_ID },
          stockVersion: "stock-v2",
        }),
      ),
      http.post(`*/api/v1/stock/adjustments/${us3.ADJUSTMENT_ID}/reject`, () =>
        HttpResponse.json({ status: "Rejected", movementProductIds: [] }),
      ),
    );
    renderWithProviders(<AdjustmentForm />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.clear(screen.getByLabelText(/^quantity/i));
    await user.type(screen.getByLabelText(/^quantity/i), "50");
    await user.click(screen.getByRole("button", { name: /submit adjustment/i }));
    await user.click(await screen.findByRole("button", { name: /reject adjustment/i }));

    await waitFor(() => {
      expect(screen.queryByText(/pending approval/i)).not.toBeInTheDocument();
    });
  });
});

describe("transfer discrepancy and count etag", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });
  it("restores a saved transfer draft for the same source location", async () => {
    const user = userEvent.setup();
    const scope = {
      userId: ownerSessionRecord.userId,
      tenantId: ownerSessionRecord.tenantId,
      locationId: us1.LOCATION_ID,
    };
    const identity = {
      formKind: "transferDraft",
      recordId: "new",
      locationId: us1.LOCATION_ID,
    };
    const key = `inventoryms.form-draft.v1:${scope.userId}:${scope.tenantId}:${scope.locationId}:transferDraft:new:${scope.locationId}`;
    setActiveLocationId(scope.tenantId, scope.locationId);
    sessionStorage.setItem(
      key,
      JSON.stringify({
        schemaVersion: 1,
        scope,
        identity,
        savedAt: "2026-12-05T10:00:00Z",
        values: {
          fromLocationId: us1.LOCATION_ID,
          toLocationId: us3.LOCATION_B_ID,
          lines: [{ productId: us1.PRODUCT_ID, quantity: "6" }],
        },
      }),
    );
    const handlers = [
      ...catalogHandlers(),
      http.get("*/api/v2/transfers", () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
    ];
    server.use(...handlers);
    renderWithProviders(<TransferWorkflow />);
    expect(
      await screen.findByText(/saved transfer draft is available/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /restore saved draft/i }));
    expect(screen.getByLabelText(/^product/i)).toHaveTextContent("Sugar 1kg");
    expect(screen.getByLabelText(/quantity to dispatch/i)).toHaveValue("6");
  });

  it("cancels a saved draft using its current transfer version", async () => {
    const user = userEvent.setup();
    let status: "Draft" | "Cancelled" = "Draft";
    let version = 1;
    const transfer = () => ({
      id: us3.TRANSFER_ID,
      fromLocationId: us1.LOCATION_ID,
      toLocationId: us3.LOCATION_B_ID,
      status,
      protocolVersion: "IncrementalV2",
      version: `transfer-${String(version)}`,
      discrepancyReason: null,
      finalShortage: false,
      legacySummary: false,
      createdAt: "2026-12-04T10:00:00Z",
      lines: [
        {
          id: us3.TRANSFER_LINE_ID,
          productId: us1.PRODUCT_ID,
          variantId: null,
          batchId: null,
          quantityDispatched: 10,
          cumulativeQuantityReceived: 0,
          outstandingQuantity: 10,
        },
      ],
    });
    server.use(
      ...catalogHandlers(),
      http.get("*/api/v2/transfers", () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
      http.get(`*/api/v2/transfers/${us3.TRANSFER_ID}`, () =>
        HttpResponse.json(transfer(), {
          headers: { ETag: `"transfer-${String(version)}"` },
        }),
      ),
      http.get(`*/api/v2/transfers/${us3.TRANSFER_ID}/receipts`, () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
      http.post(`*/api/v2/transfers/${us3.TRANSFER_ID}/cancel`, ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"transfer-1"');
        status = "Cancelled";
        version += 1;
        return HttpResponse.json(transfer(), {
          headers: { ETag: '"transfer-2"' },
        });
      }),
    );
    renderWithProviders(<TransferWorkflow initialTransferId={us3.TRANSFER_ID} />);

    await user.click(await screen.findByRole("button", { name: /cancel draft/i }));
    expect(await screen.findByText(/cancelled · incrementalv2/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /cancel draft/i }),
    ).not.toBeInTheDocument();
  });

  it("requires review before restoring a receipt from an older transfer version", async () => {
    const user = userEvent.setup();
    const scope = {
      userId: ownerSessionRecord.userId,
      tenantId: ownerSessionRecord.tenantId,
      locationId: us1.LOCATION_ID,
    };
    const identity = {
      formKind: "transferReceiving",
      recordId: us3.TRANSFER_ID,
      locationId: us1.LOCATION_ID,
    };
    const key = `inventoryms.form-draft.v1:${scope.userId}:${scope.tenantId}:${scope.locationId}:transferReceiving:${us3.TRANSFER_ID}:${scope.locationId}`;
    setActiveLocationId(scope.tenantId, scope.locationId);
    sessionStorage.setItem(
      key,
      JSON.stringify({
        schemaVersion: 1,
        scope,
        identity,
        baseVersion: "transfer-1",
        savedAt: "2026-12-05T10:00:00Z",
        values: {
          lines: [
            {
              lineId: us3.TRANSFER_LINE_ID,
              quantityReceived: "3",
              discrepancyReason: "Outer carton damaged",
            },
          ],
          discrepancyNotes: "",
          finalizeShortage: false,
        },
      }),
    );
    const transfer = {
      id: us3.TRANSFER_ID,
      fromLocationId: us1.LOCATION_ID,
      toLocationId: us3.LOCATION_B_ID,
      status: "Dispatched",
      protocolVersion: "IncrementalV2",
      version: "transfer-2",
      discrepancyReason: null,
      finalShortage: false,
      legacySummary: false,
      createdAt: "2026-12-04T10:00:00Z",
      lines: [
        {
          id: us3.TRANSFER_LINE_ID,
          productId: us1.PRODUCT_ID,
          variantId: null,
          batchId: null,
          quantityDispatched: 10,
          cumulativeQuantityReceived: 0,
          outstandingQuantity: 10,
        },
      ],
    };
    server.use(
      ...catalogHandlers(),
      http.get("*/api/v2/transfers", () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
      http.get(`*/api/v2/transfers/${us3.TRANSFER_ID}`, () =>
        HttpResponse.json(transfer, { headers: { ETag: '"transfer-2"' } }),
      ),
      http.get(`*/api/v2/transfers/${us3.TRANSFER_ID}/receipts`, () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
    );
    renderWithProviders(<TransferWorkflow initialTransferId={us3.TRANSFER_ID} />);

    expect(await screen.findByText(/earlier transfer version/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /review stale receipt/i }));
    expect(screen.getByLabelText(/quantity received now/i)).toHaveValue("3");
    expect(screen.getByLabelText(/line discrepancy note/i)).toHaveValue(
      "Outer carton damaged",
    );
    expect(screen.queryByText(/earlier transfer version/i)).not.toBeInTheDocument();
  });

  it("requires a discrepancy reason when receiving fewer units", async () => {
    const user = userEvent.setup();
    let receiveBody: unknown;
    let transferState: "Draft" | "Dispatched" | "Received" | "ReceivedWithDiscrepancy" =
      "Draft";
    let version = 1;
    let receivedQuantity = 0;
    let finalShortage = false;
    let currentDiscrepancy: string | null = null;
    const transferDetail = () => ({
      id: us3.TRANSFER_ID,
      fromLocationId: us1.LOCATION_ID,
      toLocationId: us3.LOCATION_B_ID,
      status: transferState,
      protocolVersion: "IncrementalV2",
      version: `transfer-${String(version)}`,
      discrepancyReason: currentDiscrepancy,
      finalShortage,
      legacySummary: false,
      createdAt: "2026-12-04T10:00:00Z",
      lines: [
        {
          id: us3.TRANSFER_LINE_ID,
          productId: us1.PRODUCT_ID,
          variantId: null,
          batchId: null,
          quantityDispatched: 10,
          cumulativeQuantityReceived: receivedQuantity,
          outstandingQuantity: 10 - receivedQuantity - (finalShortage ? 0 : 0),
        },
      ],
    });
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/transfers", () => {
        transferState = "Draft";
        version = 1;
        return HttpResponse.json(transferDetail(), {
          status: 201,
          headers: { ETag: '"transfer-1"' },
        });
      }),
      http.get("*/api/v2/transfers/:id", ({ params }) => {
        if (params["id"] !== us3.TRANSFER_ID) {
          return HttpResponse.json({ title: "Not found" }, { status: 404 });
        }
        return HttpResponse.json(transferDetail(), {
          headers: { ETag: `"transfer-${String(version)}"` },
        });
      }),
      http.get("*/api/v2/transfers", () =>
        HttpResponse.json({
          items: ["Draft", "Dispatched"].includes(transferState)
            ? [
                {
                  id: us3.TRANSFER_ID,
                  fromLocationId: us1.LOCATION_ID,
                  toLocationId: us3.LOCATION_B_ID,
                  status: "Dispatched",
                  protocolVersion: "IncrementalV2",
                  version: `"transfer-${String(version)}"`,
                  finalShortage,
                  createdAt: "2026-12-04T10:00:00Z",
                  lineCount: 1,
                  totalDispatched: 10,
                  totalReceived: receivedQuantity,
                  totalOutstanding: 10 - receivedQuantity,
                },
              ]
            : [],
          page: 1,
          pageSize: 50,
          totalCount: ["Draft", "Dispatched"].includes(transferState) ? 1 : 0,
        }),
      ),
      http.post("*/api/v2/transfers/:id/dispatch", ({ params }) => {
        if (params["id"] !== us3.TRANSFER_ID) {
          return HttpResponse.json({ title: "Not found" }, { status: 404 });
        }
        transferState = "Dispatched";
        version = 2;
        return HttpResponse.json(transferDetail(), {
          headers: { ETag: '"transfer-2"' },
        });
      }),
      http.post("*/api/v2/transfers/:id/receipts", async ({ params, request }) => {
        if (params["id"] !== us3.TRANSFER_ID) {
          return HttpResponse.json({ title: "Not found" }, { status: 404 });
        }
        receiveBody = await request.json();
        const body = receiveBody as {
          lines: { quantityReceived: number; discrepancyReason?: string }[];
          isFinal: boolean;
          discrepancyReason?: string;
        };
        receivedQuantity += body.lines.reduce(
          (total, line) => total + line.quantityReceived,
          0,
        );
        if (body.isFinal) {
          finalShortage = receivedQuantity < 10;
          transferState = finalShortage ? "ReceivedWithDiscrepancy" : "Received";
          currentDiscrepancy = body.discrepancyReason ?? null;
        } else {
          currentDiscrepancy =
            body.lines.find((line) => line.discrepancyReason)?.discrepancyReason ??
            null;
        }
        version += 1;
        return HttpResponse.json(transferDetail(), {
          headers: { ETag: '"transfer-3"' },
        });
      }),
      http.get("*/api/v2/transfers/:id/receipts", () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
    );
    renderWithProviders(<TransferWorkflow />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/from location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(
      user,
      screen.getByLabelText(/to location/i),
      us3.LOCATION_B_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.clear(screen.getByLabelText(/quantity to dispatch/i));
    await user.type(screen.getByLabelText(/quantity to dispatch/i), "10");
    await user.click(screen.getByRole("button", { name: /save transfer draft/i }));
    await user.click(await screen.findByRole("button", { name: /dispatch transfer/i }));
    await user.clear(await screen.findByLabelText(/quantity received now/i));
    await user.type(screen.getByLabelText(/quantity received now/i), "8");
    await user.type(
      screen.getByLabelText(/line discrepancy note/i),
      "Two bags damaged in transit",
    );
    await user.click(screen.getByRole("button", { name: /^save receipt$/i }));
    await waitFor(() => {
      expect(receiveBody).toMatchObject({
        lines: [
          { quantityReceived: 8, discrepancyReason: "Two bags damaged in transit" },
        ],
        isFinal: false,
      });
    });
    await user.click(screen.getByRole("checkbox", { name: /finalize and close/i }));
    await user.clear(screen.getByLabelText(/quantity received now/i));
    await user.type(screen.getByLabelText(/quantity received now/i), "0");
    expect(screen.getByRole("button", { name: /^save receipt$/i })).toBeDisabled();
    await user.type(
      screen.getByLabelText(/final discrepancy reason/i),
      "Remaining units lost in transit",
    );
    await user.click(screen.getByRole("button", { name: /^save receipt$/i }));
    await waitFor(() => {
      expect(receiveBody).toMatchObject({
        lines: [{ quantityReceived: 0 }],
        isFinal: true,
        discrepancyReason: "Remaining units lost in transit",
      });
    });
    expect(await screen.findByText(/final shortage recorded/i)).toBeInTheDocument();
  });

  it("rejects a submitted count", async () => {
    const user = userEvent.setup();
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/counts", () =>
        HttpResponse.json(countSummary(), {
          status: 201,
          headers: { ETag: '"count-1"' },
        }),
      ),
      http.put(`*/api/v2/counts/${us3.COUNT_ID}/lines`, () =>
        HttpResponse.json(countSummary("Counting", 1), {
          headers: { ETag: '"count-2"' },
        }),
      ),
      http.post(`*/api/v2/counts/${us3.COUNT_ID}/submit`, () =>
        HttpResponse.json(countSummary("AwaitingApproval", 1), {
          headers: { ETag: '"count-2"' },
        }),
      ),
      http.post(`*/api/v2/counts/${us3.COUNT_ID}/reject`, () =>
        HttpResponse.json(countSummary("Rejected", 1), {
          headers: { ETag: '"count-3"' },
        }),
      ),
    );
    renderWithProviders(<CountWorkflow />, { session: ownerSessionRecord });
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/count scope/i), "Full");
    await user.click(screen.getByRole("button", { name: /open count/i }));
    await user.type(await screen.findByLabelText(/counted quantity/i), "7");
    await user.click(screen.getByRole("button", { name: /save counted lines/i }));
    await user.click(await screen.findByRole("button", { name: /submit count/i }));
    await user.type(screen.getByLabelText(/reviewer reason/i), "Recount required");
    await user.click(await screen.findByRole("button", { name: /reject count/i }));
    expect(await screen.findByText(/Rejected/i)).toBeInTheDocument();
  });

  it("matches a scanned barcode to a catalogue product during counting", async () => {
    const user = userEvent.setup();
    const scannedBarcodes: string[] = [];
    server.use(
      http.get(`*/api/v2/counts/${us3.COUNT_ID}/lines`, ({ request }) => {
        const barcode = new URL(request.url).searchParams.get("Barcode");
        if (barcode) scannedBarcodes.push(barcode);
        return HttpResponse.json(
          countPage([
            {
              ...us3.openCount.lines[0],
              productName: "Sugar 1kg",
              barcode: "6001234567890",
            },
          ]),
        );
      }),
      ...catalogHandlers(),
      http.post("*/api/v2/counts", () =>
        HttpResponse.json(countSummary(), {
          status: 201,
          headers: { ETag: '"count-1"' },
        }),
      ),
    );
    renderWithProviders(<CountWorkflow />, { session: ownerSessionRecord });
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/count scope/i), "Spot");
    await user.click(screen.getByRole("button", { name: /open count/i }));
    await screen.findByLabelText(/counted quantity/i);
    for (const key of "6001234567890") {
      document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await waitFor(() => {
      expect(scannedBarcodes).toContain("6001234567890");
      expect(screen.getByLabelText(/^count line/i)).toHaveTextContent(/sugar 1kg/i);
    });
  });

  it("opens a dispatched transfer from the saved transfer list", async () => {
    const user = userEvent.setup();
    server.use(
      ...catalogHandlers(),
      http.get("*/api/v2/transfers", () =>
        HttpResponse.json({
          items: [
            {
              id: us3.TRANSFER_ID,
              fromLocationId: us1.LOCATION_ID,
              toLocationId: us3.LOCATION_B_ID,
              status: "Dispatched",
              protocolVersion: "IncrementalV2",
              version: '"transfer-2"',
              finalShortage: false,
              createdAt: "2026-12-04T10:00:00Z",
              lineCount: 1,
              totalDispatched: 10,
              totalReceived: 0,
              totalOutstanding: 10,
            },
          ],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
      http.get(`*/api/v2/transfers/${us3.TRANSFER_ID}`, () =>
        HttpResponse.json(
          {
            id: us3.TRANSFER_ID,
            fromLocationId: us1.LOCATION_ID,
            toLocationId: us3.LOCATION_B_ID,
            status: "Dispatched",
            protocolVersion: "IncrementalV2",
            version: "transfer-2",
            discrepancyReason: null,
            finalShortage: false,
            legacySummary: false,
            createdAt: "2026-12-04T10:00:00Z",
            lines: [
              {
                id: us3.TRANSFER_LINE_ID,
                productId: us1.PRODUCT_ID,
                variantId: null,
                batchId: null,
                quantityDispatched: 10,
                cumulativeQuantityReceived: 0,
                outstandingQuantity: 10,
              },
            ],
          },
          { headers: { ETag: '"transfer-2"' } },
        ),
      ),
      http.get(`*/api/v2/transfers/${us3.TRANSFER_ID}/receipts`, () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 }),
      ),
    );

    renderWithProviders(<TransferWorkflow />);
    await user.click(
      await screen.findByRole("button", {
        name: new RegExp(
          `open dispatched transfer ${us3.TRANSFER_ID.slice(0, 8)}`,
          "i",
        ),
      }),
    );
    expect(await screen.findByText(/10 still outstanding/i)).toBeInTheDocument();
    expect(await screen.findByLabelText(/quantity received now/i)).toBeInTheDocument();
  });

  it("recovers from a stale count ETag on line save", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    server.use(
      ...catalogHandlers(),
      http.post("*/api/v2/counts", () =>
        HttpResponse.json(countSummary(), {
          status: 201,
          headers: { ETag: '"count-1"' },
        }),
      ),
      http.put(`*/api/v2/counts/${us3.COUNT_ID}/lines`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(us3.staleEtagProblem, {
            status: 412,
            headers: { "Content-Type": "application/problem+json" },
          });
        }
        return HttpResponse.json(countSummary("Counting", 1), {
          headers: { ETag: '"count-2"' },
        });
      }),
      http.post(`*/api/v2/counts/${us3.COUNT_ID}/submit`, () =>
        HttpResponse.json(countSummary("AwaitingApproval", 1), {
          headers: { ETag: '"count-2"' },
        }),
      ),
      http.post(`*/api/v2/counts/${us3.COUNT_ID}/approve`, () =>
        HttpResponse.json(countSummary("Approved", 1), {
          headers: { ETag: '"count-3"' },
        }),
      ),
    );
    renderWithProviders(<CountWorkflow />, { session: ownerSessionRecord });
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/count scope/i), "Spot");
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.click(screen.getByRole("button", { name: /open count/i }));
    await user.type(await screen.findByLabelText(/counted quantity/i), "7");
    await user.click(screen.getByRole("button", { name: /save counted lines/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /changed since you loaded/i,
    );
    await user.click(screen.getByRole("button", { name: /save counted lines/i }));
    await user.click(await screen.findByRole("button", { name: /submit count/i }));
    await user.type(screen.getByLabelText(/reviewer reason/i), "Verified quantity");
    await user.click(await screen.findByRole("button", { name: /approve count/i }));
    expect(await screen.findByText(/Approved/i)).toBeInTheDocument();
  });
});
