import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../shared/test/msw/server";
import { renderWithProviders } from "../../shared/test/render";
import { selectRadixOption } from "../../shared/test/select-radix";
import * as us1 from "../../../tests/fixtures/provider/us1";
import * as us3 from "../../../tests/fixtures/provider/us3";
import { ConsumptionForm } from "./consumption/consumption-form";

describe("positive stock intent", () => {
  it("lets staff enter a positive used quantity and preserves server-side consumption intent", async () => {
    const user = userEvent.setup();
    let requestBody: unknown;
    server.use(
      http.get("*/api/v1/locations", () => HttpResponse.json([us1.locationRecord])),
      http.get("*/api/v1/products", () => HttpResponse.json(us1.pagedProducts)),
      http.get("*/api/v1/stock/adjustment-reasons", () =>
        HttpResponse.json(us3.adjustmentReasons),
      ),
      http.get("*/api/v2/stock/version", () =>
        HttpResponse.json({ version: "stock-v1" }, { headers: { ETag: '"stock-v1"' } }),
      ),
      http.post("*/api/v2/stock/consumption", async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(
          { result: us3.appliedAdjustment, stockVersion: "stock-v2" },
          { headers: { ETag: '"stock-v2"' } },
        );
      }),
    );

    renderWithProviders(<ConsumptionForm />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    const quantity = screen.getByLabelText(/quantity used/i);
    expect(screen.queryByText(/negative delta/i)).not.toBeInTheDocument();
    await user.type(quantity, "3");
    await selectRadixOption(user, screen.getByLabelText(/^reason/i), "PersonalUse");
    await user.click(screen.getByRole("button", { name: /record consumption/i }));
    expect(await screen.findByText(/consumption applied/i)).toBeInTheDocument();
    expect(requestBody).toMatchObject({
      lines: [{ productId: us1.PRODUCT_ID, quantity: 3, direction: "Decrease" }],
    });
  });

  it("surfaces stale stock and preserves entered consumption for correction", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/locations", () => HttpResponse.json([us1.locationRecord])),
      http.get("*/api/v1/products", () => HttpResponse.json(us1.pagedProducts)),
      http.get("*/api/v1/stock/adjustment-reasons", () =>
        HttpResponse.json(us3.adjustmentReasons),
      ),
      http.get("*/api/v2/stock/version", () =>
        HttpResponse.json({ version: "stock-v1" }, { headers: { ETag: '"stock-v1"' } }),
      ),
      http.post("*/api/v2/stock/consumption", () =>
        HttpResponse.json(us3.staleEtagProblem, {
          status: 412,
          headers: { "Content-Type": "application/problem+json" },
        }),
      ),
    );
    renderWithProviders(<ConsumptionForm />);
    await selectRadixOption(
      user,
      await screen.findByLabelText(/^location/i),
      us1.LOCATION_ID,
    );
    await selectRadixOption(user, screen.getByLabelText(/^product/i), us1.PRODUCT_ID);
    await user.type(screen.getByLabelText(/quantity used/i), "2");
    await user.click(screen.getByRole("button", { name: /record consumption/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /changed since you loaded/i,
    );
    expect(screen.getByLabelText(/quantity used/i)).toHaveValue("2");
  });
});
