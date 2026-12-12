import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductForm } from "./product-form";
import { hasUnsavedWorkForLocation } from "../../../shared/forms/unsaved-work-store";
import { createProduct, updateProduct } from "./api/products-api";
import { createCategory } from "../categories/api/categories-api";
import { selectRadixOption } from "../../../shared/test/select-radix";

vi.mock("../../../shared/auth/session-context", () => ({
  useSession: () => ({
    session: {
      userId: "user-a",
      tenantId: "tenant-a",
      permissions: ["ManagePricing"],
      locationScope: ["location-a"],
    },
  }),
}));
vi.mock("../../../shared/location/use-active-location", () => ({
  useActiveLocationId: () => "location-a",
}));
vi.mock("../categories/api/categories-api", () => ({
  fetchCategories: () => Promise.resolve([]),
  createCategory: vi
    .fn()
    .mockRejectedValueOnce(new Error("Category service unavailable"))
    .mockResolvedValue({
      id: "category-new",
      name: "Food",
      parentId: null,
      children: [],
    }),
}));
vi.mock("./api/products-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api/products-api")>();
  return {
    ...actual,
    fetchTaxTreatments: () => Promise.resolve([]),
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
  };
});
vi.mock("../../onboarding/mark-onboarding-step", () => ({
  useMarkOnboardingStep: () => vi.fn(),
}));

afterEach(() => {
  cleanup();
});

describe("product form unsaved work guard", () => {
  it("creates a category inline and lets the user cancel category creation", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProductForm onCreated={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Add category" }));
    const saveCategory = screen.getByRole("button", { name: "Save category" });
    expect(saveCategory).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "New category name" }), "Food");
    expect(saveCategory).toBeEnabled();
    await user.click(saveCategory);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save category" }));

    await waitFor(() => {
      expect(createCategory).toHaveBeenCalledTimes(2);
      expect(createCategory).toHaveBeenLastCalledWith({ name: "Food", parentId: null });
      expect(screen.queryByRole("textbox", { name: "New category name" })).toBeNull();
    });

    await user.click(screen.getByRole("button", { name: "Add category" }));
    await user.type(
      screen.getByRole("textbox", { name: "New category name" }),
      "Waste",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "New category name" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Close the product form" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    await waitFor(() => {
      expect(hasUnsavedWorkForLocation("location-a")).toBe(false);
    });
  });

  it("registers dirty fields and discards them only after explicit confirmation", async () => {
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProductForm onCreated={vi.fn()} onClose={onClose} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(hasUnsavedWorkForLocation("location-a")).toBe(false);
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Product name" }), {
      target: { value: "Beans" },
    });
    await waitFor(() => {
      expect(hasUnsavedWorkForLocation("location-a")).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Close the product form" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
    expect(hasUnsavedWorkForLocation("location-a")).toBe(false);
    expect(screen.getByRole("textbox", { name: "Product name" })).toHaveValue("");
  });

  it("creates a variant product from trimmed attributes and entered variants", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const product = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Coffee",
      description: null,
      sku: "COFFEE",
      barcode: null,
      categoryId: null,
      unitOfMeasure: "Each",
      allowFractional: false,
      sellingPrice: "12",
      costPrice: null,
      taxTreatmentCode: null,
      trackingMode: "Variant",
      status: "Active",
      reorderPoint: null,
      reorderQuantity: null,
      leadTimeDays: null,
      variantAttributes: ["Size", "Colour"],
      variants: [],
    };
    vi.mocked(createProduct).mockResolvedValueOnce(product);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProductForm onCreated={onCreated} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Product name" }), {
      target: { value: "Coffee" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "SKU" }), {
      target: { value: "COFFEE" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Selling price" }), {
      target: { value: "12" },
    });
    await selectRadixOption(user, screen.getByLabelText("Tracking mode"), "Variant");
    fireEvent.change(screen.getByRole("textbox", { name: "Variant attributes" }), {
      target: { value: " Size, Colour " },
    });
    await user.click(screen.getByRole("button", { name: "Add variant" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Size" }), {
      target: { value: "Large" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Colour" }), {
      target: { value: "Blue" },
    });
    fireEvent.change(
      within(screen.getByRole("group", { name: "Variant 1" })).getByRole("textbox", {
        name: "SKU",
      }),
      { target: { value: "COFFEE-L-B" } },
    );
    await user.click(screen.getByRole("button", { name: "Save product" }));

    await waitFor(() => {
      expect(createProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Coffee",
          sku: "COFFEE",
          trackingMode: "Variant",
          variantAttributes: ["Size", "Colour"],
          variants: [
            {
              attributeValues: { Size: "Large", Colour: "Blue" },
              sku: "COFFEE-L-B",
            },
          ],
        }),
      );
      expect(onCreated).toHaveBeenCalledWith(product);
    });
  });

  it("updates an existing product with its version and keeps tracking mode fixed", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const existing = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Coffee",
      description: null,
      sku: "COFFEE",
      barcode: null,
      categoryId: null,
      unitOfMeasure: "Each",
      allowFractional: false,
      sellingPrice: "12",
      costPrice: null,
      taxTreatmentCode: null,
      trackingMode: "Batch",
      status: "Active",
      reorderPoint: null,
      reorderQuantity: null,
      leadTimeDays: null,
      variantAttributes: [],
      variants: [],
    };
    vi.mocked(updateProduct).mockResolvedValueOnce(existing);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProductForm
          onCreated={onCreated}
          onClose={vi.fn()}
          initialProduct={existing}
          etag='"product-v4"'
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/tracking mode is fixed/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Tracking mode")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Selling price" }), {
      target: { value: "13" },
    });
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(updateProduct).toHaveBeenCalledWith(
        existing.id,
        expect.objectContaining({ sellingPrice: "13", trackingMode: "Batch" }),
        '"product-v4"',
      );
      expect(onCreated).toHaveBeenCalledWith(existing);
    });
  });

  it("reports invalid required product fields before showing batch tracking guidance", async () => {
    const user = userEvent.setup();
    vi.mocked(createProduct).mockClear();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProductForm onCreated={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Save product" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/enter a product name/i);
    await selectRadixOption(user, screen.getByLabelText("Tracking mode"), "Batch");

    expect(
      screen.getByText(/batch numbers and dates are captured/i),
    ).toBeInTheDocument();
    expect(createProduct).not.toHaveBeenCalled();
  });
});
