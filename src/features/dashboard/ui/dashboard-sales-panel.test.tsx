import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../../shared/test/msw/server";
import { renderWithRouter } from "../../../shared/test/render-router";
import { locationRecord } from "../../../../tests/fixtures/provider/us1";
import { DashboardSalesPanel } from "./dashboard-sales-panel";

describe("dashboard sales trend", () => {
  it("switches between an empty weekly comparison and today's sales", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/locations", () => HttpResponse.json([locationRecord])),
      http.get("*/api/v1/reports/sales", ({ request }) => {
        const url = new URL(request.url);
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        if (from !== to) {
          return HttpResponse.json({
            totalSales: "0.00",
            transactions: 0,
            rows: [],
          });
        }
        return HttpResponse.json({
          totalSales: "10.00",
          transactions: 1,
          rows: [
            {
              saleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              occurredAt: new Date().toISOString(),
              locationId: locationRecord.id,
              staffId: "owner",
              subtotal: "10.00",
              discount: "0.00",
              tax: "0.00",
              total: "10.00",
              status: "Completed",
            },
          ],
        });
      }),
    );
    renderWithRouter(<DashboardSalesPanel todaySales="12.00" priorSales="8.00" />);

    expect(
      await screen.findByRole("img", { name: /today versus same day last week/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "daily" }));
    expect(await screen.findByRole("img", { name: "Sales trend" })).toBeInTheDocument();
    expect(await screen.findByText(/total/i)).toBeInTheDocument();
  });

  it("uses the supplied comparison values when the sales trend request fails", async () => {
    server.use(
      http.get("*/api/v1/locations", () => HttpResponse.json([locationRecord])),
      http.get("*/api/v1/reports/sales", () =>
        HttpResponse.json({ detail: "Report unavailable" }, { status: 503 }),
      ),
    );
    renderWithRouter(<DashboardSalesPanel todaySales="12.00" priorSales="8.00" />);

    expect(
      await screen.findByRole("img", { name: /today versus same day last week/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByText("Same day last week")).toBeInTheDocument();
  });
});
