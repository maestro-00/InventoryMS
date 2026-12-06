import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../shared/test/msw/server";
import { fetchSales } from "./api/sales-api";
import { SaleHistory } from "./sale-history";
import { SaleDetail } from "./sale-detail";
import { renderWithRouter } from "../../../shared/test/render-router";
import { screen } from "@testing-library/react";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import { saleSchema } from "./api/sales-api";

describe("sales history query", () => {
  it("shows a named receipt action that links to the saved sale detail", async () => {
    server.use(
      http.get("*/api/v1/sales", () =>
        HttpResponse.json({
          items: [us1.completedSale],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
    );
    renderWithRouter(<SaleHistory filters={{ locationId: us1.LOCATION_ID }} />);

    const action = await screen.findByRole("link", {
      name: /view receipt and actions/i,
    });
    expect(action).toHaveAttribute("href", `/sales/${us1.SALE_ID}`);
  });

  it("renders saved sale line identity and keeps after-sale context when no shift is open", () => {
    const sale = saleSchema.parse({
      ...us1.completedSale,
      lines: [{ ...us1.completedSale.lines[0], qtyReturned: "1", qtyReturnable: "1" }],
    });
    renderWithRouter(<SaleDetail sale={sale} products={[]} shiftsPending={false} />);

    expect(screen.getByText(/items and return eligibility/i)).toBeInTheDocument();
    expect(screen.getByText(/1 returned · 1 returnable/i)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /after-sale actions need an open shift/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open registers/i })).toBeInTheDocument();
  });

  it("sends URL-selected date, location and status filters to the server", async () => {
    server.use(
      http.get("*/api/v1/sales", ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("From")).toBe("2026-11-01T00:00:00.000Z");
        expect(url.searchParams.get("To")).toBe("2026-11-30T23:59:59.999Z");
        expect(url.searchParams.get("LocationId")).toBe(
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        );
        expect(url.searchParams.get("Status")).toBe("Completed");
        return HttpResponse.json({ items: [], page: 1, pageSize: 50, totalCount: 0 });
      }),
    );

    const result = await fetchSales({
      from: "2026-11-01T00:00:00.000Z",
      to: "2026-11-30T23:59:59.999Z",
      locationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      status: "Completed",
    });

    expect(result.totalCount).toBe(0);
  });
});
