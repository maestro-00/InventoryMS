import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { server } from "../../shared/test/msw/server";
import { renderWithRouter } from "../../shared/test/render-router";
import { pagedProducts, productRecord } from "../../../tests/fixtures/provider/us1";
import { ProductList, type ProductListFilters } from "./products/product-list";
import { ProductForm } from "./products/product-form";
import { CategoryMaintenance } from "./categories/category-maintenance";
import { categoryTree, taxTreatments } from "../../../tests/fixtures/provider/us1";

describe("catalogue journey", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  function ProductListHarness({
    onUpdate = vi.fn(),
  }: {
    onUpdate?: (filters: ProductListFilters) => void;
  }) {
    const [filters, setFilters] = useState<ProductListFilters>({
      search: "",
      categoryId: "",
      sort: "Name",
      page: 1,
      pageSize: 1,
    });
    return (
      <ProductList
        onCreate={vi.fn()}
        filters={filters}
        onFiltersChange={(next) => {
          setFilters(next);
          onUpdate(next);
        }}
      />
    );
  }

  it("finds products beyond the first server page", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/products", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("page") === "2") {
          return HttpResponse.json({
            ...pagedProducts,
            page: 2,
            pageSize: 1,
            totalCount: 51,
            items: [
              {
                ...productRecord,
                id: "44444444-4444-4444-8444-444444444444",
                name: "Zinc tablets",
              },
            ],
          });
        }
        return HttpResponse.json({ ...pagedProducts, pageSize: 1, totalCount: 51 });
      }),
    );

    renderWithRouter(<ProductListHarness />);

    expect(
      await screen.findByRole("searchbox", { name: /search products/i }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /next page/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole("button", { name: /next page/i }));
    expect(
      await screen.findByRole("link", { name: /zinc tablets details/i }),
    ).toBeInTheDocument();
  });

  it("cancels a superseded search request and renders the latest result", async () => {
    const user = userEvent.setup();
    let firstSignal: AbortSignal | undefined;
    server.use(
      http.get("*/api/v1/products", async ({ request }) => {
        const search = new URL(request.url).searchParams.get("search");
        if (search === "a") {
          firstSignal = request.signal;
          await new Promise((resolve) => setTimeout(resolve, 100));
          return HttpResponse.json({
            ...pagedProducts,
            items: [{ ...productRecord, name: "Stale result" }],
          });
        }
        if (search === "ab") {
          return HttpResponse.json({
            ...pagedProducts,
            items: [{ ...productRecord, name: "Latest result" }],
          });
        }
        return HttpResponse.json(pagedProducts);
      }),
    );

    renderWithRouter(<ProductListHarness />);
    const search = await screen.findByRole("searchbox", { name: /search products/i });
    await user.type(search, "a");
    await waitFor(() => {
      expect(firstSignal).toBeDefined();
    });
    await user.type(search, "b");

    await waitFor(() => {
      expect(firstSignal?.aborted).toBe(true);
    });
    expect(
      await screen.findByRole("link", { name: /latest result details/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /stale result details/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps catalogue filters and selected product identity when returning from detail", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    server.use(http.get("*/api/v1/products", () => HttpResponse.json(pagedProducts)));

    renderWithRouter(<ProductListHarness onUpdate={onUpdate} />);

    const search = await screen.findByRole("searchbox", { name: /search products/i });
    await user.type(search, "Sugar");
    await waitFor(() => {
      expect(onUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "Sugar", page: 1 }),
      );
    });
    expect(screen.getByRole("link", { name: /sugar 1kg details/i })).toHaveAttribute(
      "href",
      expect.stringContaining("productId="),
    );
  });

  it("restores an in-progress product draft after the form is remounted", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/locations", () =>
        HttpResponse.json([
          {
            id: "33333333-3333-4333-8333-333333333333",
            name: "Main",
            kind: "Shop",
            isActive: true,
          },
        ]),
      ),
      http.get("*/api/v1/categories", () => HttpResponse.json(categoryTree)),
      http.get("*/api/v1/tax-treatments", () => HttpResponse.json(taxTreatments)),
    );
    const form = () => <ProductForm onCreated={vi.fn()} onClose={vi.fn()} />;

    const firstMount = renderWithRouter(form());
    await user.type(await screen.findByLabelText(/product name/i), "Beans");
    await waitFor(() => {
      const entries = Array.from(
        { length: sessionStorage.length },
        (_, index) => sessionStorage.getItem(sessionStorage.key(index) ?? "") ?? "",
      );
      expect(entries.some((entry) => entry.includes('"name":"Beans"'))).toBe(true);
    });
    firstMount.unmount();
    renderWithRouter(form());

    await waitFor(() =>
      expect(screen.getByLabelText(/product name/i)).toHaveValue("Beans"),
    );
  });

  it("restores an in-progress category draft after the editor is remounted", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/locations", () =>
        HttpResponse.json([
          {
            id: "33333333-3333-4333-8333-333333333333",
            name: "Main",
            kind: "Shop",
            isActive: true,
          },
        ]),
      ),
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
    );

    const firstMount = renderWithRouter(<CategoryMaintenance />);
    await user.type(await screen.findByLabelText(/new category name/i), "Staples");
    firstMount.unmount();
    renderWithRouter(<CategoryMaintenance />);

    expect(await screen.findByLabelText(/new category name/i)).toHaveValue("Staples");
  });
});
