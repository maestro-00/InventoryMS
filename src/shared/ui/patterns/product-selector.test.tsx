import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { productRecord } from "../../../../tests/fixtures/provider/us1";
import { server } from "../../../shared/test/msw/server";
import { renderWithProviders } from "../../../shared/test/render";
import type { ProductRecord } from "../../../features/catalogue/products/api/products-api";
import { ProductSelector } from "./product-selector";

describe("ProductSelector", () => {
  it("keeps the selected product identity while moving to another server page", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/products", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page") ?? "1");
        return HttpResponse.json({
          items:
            page === 1
              ? [productRecord]
              : [
                  {
                    ...productRecord,
                    id: "44444444-4444-4444-8444-444444444444",
                    name: "Zinc tablets",
                    sku: "ZINC-1",
                  },
                ],
          page,
          pageSize: 1,
          totalCount: 2,
        });
      }),
    );
    const changed = vi.fn<(product: ProductRecord | null) => void>();

    renderWithProviders(
      <ProductSelector selected={null} onChange={changed} pageSize={1} />,
    );

    await user.click(await screen.findByRole("button", { name: /sugar 1kg/i }));
    const selected = changed.mock.calls[0]?.[0];
    expect(selected).toMatchObject({ id: productRecord.id, name: "Sugar 1kg" });
    await user.click(screen.getByRole("button", { name: /next page/i }));
    expect(
      await screen.findByRole("button", { name: /zinc tablets/i }),
    ).toBeInTheDocument();

    renderWithProviders(
      <ProductSelector selected={selected ?? null} onChange={changed} pageSize={1} />,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/selected sugar 1kg/i);
  });
});
