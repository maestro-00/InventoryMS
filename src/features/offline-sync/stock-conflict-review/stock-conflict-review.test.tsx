import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../shared/test/msw/server";
import { StockConflictReview } from "./stock-conflict-review";

describe("stock conflict review", () => {
  it("offers acceptAsIs and adjustWithReason actions", async () => {
    const user = userEvent.setup();
    const resolutions: Array<{ saleId: string; body: Record<string, unknown> }> = [];
    const open = [
      {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        clientSaleId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        locationId: "55555555-5555-4555-8555-555555555555",
        registerId: "22222222-2222-4222-8222-222222222222",
        shiftId: "33333333-3333-4333-8333-333333333333",
        grandTotal: 25,
        stockConflictFlag: true,
        blockerCodes: ["StockConflict"],
        lines: [
          {
            productId: "44444444-4444-4444-8444-444444444444",
            productName: "Sugar 1kg",
            qty: 2,
            unitPrice: 10,
            lineTotal: 20,
          },
        ],
      },
      {
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        clientSaleId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        locationId: "55555555-5555-4555-8555-555555555555",
        registerId: "22222222-2222-4222-8222-222222222222",
        shiftId: "33333333-3333-4333-8333-333333333333",
        grandTotal: 10,
        stockConflictFlag: true,
        blockerCodes: ["StockConflict"],
        lines: [
          {
            productId: "44444444-4444-4444-8444-444444444445",
            productName: "Rice 1kg",
            qty: 1,
            unitPrice: 10,
            lineTotal: 10,
          },
        ],
      },
    ];
    server.use(
      http.get("*/api/v1/sync/conflicts", () => HttpResponse.json(open)),
      http.post("*/api/v1/sync/conflicts/:saleId/resolve", async ({ request }) => {
        const saleId = new URL(request.url).pathname.split("/").at(-2) ?? "";
        const rawBody: unknown = await request.json();
        const body =
          typeof rawBody === "object" && rawBody !== null
            ? (rawBody as Record<string, unknown>)
            : {};
        resolutions.push({ saleId, body });
        return HttpResponse.json({ ok: true });
      }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <StockConflictReview />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(/sale dddddddd-dddd-4ddd-8ddd-dddddddddddd/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/sugar 1kg · 2 sold · gh₵20\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/gh₵25\.00/i)).toBeInTheDocument();
    expect(
      screen.getAllByText(/inventoryx remains authoritative for stock/i),
    ).toHaveLength(2);
    const acceptButtons = screen.getAllByRole("button", {
      name: /review accept as-is/i,
    });
    const firstAcceptButton = acceptButtons[0];
    if (!firstAcceptButton) throw new Error("Missing accept-as-is review action.");
    await user.click(firstAcceptButton);
    expect(
      await screen.findByRole("region", { name: /review stock conflict resolution/i }),
    ).toBeInTheDocument();
    expect(resolutions).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: /confirm accept as-is/i }));
    await user.type(screen.getByLabelText(/adjustment reason/i), "count corrected");
    await user.clear(screen.getByLabelText(/quantity correction for rice 1kg/i));
    await user.type(screen.getByLabelText(/quantity correction for rice 1kg/i), "-1");
    const adjustmentButtons = screen.getAllByRole("button", {
      name: /review adjustment/i,
    });
    const secondAdjustmentButton = adjustmentButtons[1];
    if (!secondAdjustmentButton) throw new Error("Missing adjustment review action.");
    await user.click(secondAdjustmentButton);
    await user.click(screen.getByRole("button", { name: /confirm adjustment/i }));
    await vi.waitFor(() => {
      expect(resolutions).toEqual([
        {
          saleId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          body: {
            resolution: "acceptAsIs",
            reasonCode: null,
            note: "Accepted as-is after review",
            adjustments: [],
          },
        },
        {
          saleId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          body: {
            resolution: "adjustWithReason",
            reasonCode: "count corrected",
            note: "count corrected",
            adjustments: [
              { productId: "44444444-4444-4444-8444-444444444445", qtyDelta: -1 },
            ],
          },
        },
      ]);
    });
  });
});
