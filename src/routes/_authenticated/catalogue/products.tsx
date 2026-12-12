import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { ProductForm } from "../../../features/catalogue/products/product-form";
import {
  ProductList,
  type ProductListFilters,
} from "../../../features/catalogue/products/product-list";
import { fetchProduct } from "../../../features/catalogue/products/api/products-api";
import { PRODUCT_SORTS } from "../../../features/catalogue/products/api/products-api";
import { useSession } from "../../../shared/auth/session-context";
import { hasPermission } from "../../../shared/auth/access-policy";
import { Button } from "../../../shared/ui/button";

const searchSchema = z.object({
  search: z.string().catch(""),
  categoryId: z.string().catch(""),
  sort: z.enum(PRODUCT_SORTS).catch("Name"),
  page: z.coerce.number().int().min(1).catch(1),
  productId: z.uuid().optional(),
});

export const Route = createFileRoute("/_authenticated/catalogue/products")({
  validateSearch: searchSchema,
  component: ProductsPage,
});

function ProductsPage() {
  const [creating, setCreating] = useState(false);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { session } = useSession();
  const canManagePricing = session ? hasPermission(session, "ManagePricing") : false;
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["product-detail", session?.tenantId ?? "anonymous", search.productId],
    queryFn: () => {
      if (!search.productId)
        throw new Error("Product id is required for detail lookup.");
      return fetchProduct(search.productId);
    },
    enabled: Boolean(search.productId),
  });
  const filters: ProductListFilters = {
    search: search.search,
    categoryId: search.categoryId,
    sort: search.sort,
    page: search.page,
    pageSize: 50,
  };
  const onFiltersChange = (next: ProductListFilters) => {
    void navigate({ search: (current) => ({ ...current, ...next }), replace: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Products</h1>
        {!creating && canManagePricing ? (
          <Button
            type="button"
            onClick={() => {
              setCreating(true);
            }}
          >
            Add a product
          </Button>
        ) : null}
      </div>

      {creating ? (
        <ProductForm
          {...(detail.data ? { initialProduct: detail.data.product } : {})}
          {...(detail.data?.etag ? { etag: detail.data.etag } : {})}
          onClose={() => {
            setCreating(false);
          }}
          onCreated={(product) => {
            setCreating(false);
            void queryClient.invalidateQueries({
              queryKey: [
                "product-detail",
                session?.tenantId ?? "anonymous",
                product.id,
              ],
            });
          }}
        />
      ) : null}

      {search.productId ? (
        <section className="flex flex-col gap-4" aria-label="Product details">
          {!creating ? (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void navigate({
                  search: ({ productId: _productId, ...current }) => current,
                })
              }
            >
              Back to results
            </Button>
          ) : null}
          {detail.isPending ? <p role="status">Loading product details…</p> : null}
          {detail.isError ? (
            <p role="alert">
              Product details could not be loaded. Return to the results and try again.
            </p>
          ) : null}
          {detail.data ? (
            <article className="rounded-lg border p-4">
              <h2 className="text-xl font-semibold">{detail.data.product.name}</h2>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                <div>
                  <dt className="text-sm text-muted-foreground">SKU</dt>
                  <dd>{detail.data.product.sku ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Selling price</dt>
                  <dd>{detail.data.product.sellingPrice}</dd>
                </div>
                {session && hasPermission(session, "ViewProfit") ? (
                  <div>
                    <dt className="text-sm text-muted-foreground">Cost price</dt>
                    <dd>{detail.data.product.costPrice ?? "—"}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-sm text-muted-foreground">Tracking</dt>
                  <dd>{detail.data.product.trackingMode}</dd>
                </div>
              </dl>
              {session && hasPermission(session, "ManagePricing") ? (
                <Button
                  type="button"
                  className="mt-4"
                  onClick={() => {
                    setCreating(true);
                  }}
                >
                  Edit product
                </Button>
              ) : null}
            </article>
          ) : null}
        </section>
      ) : (
        <ProductList
          filters={filters}
          onFiltersChange={onFiltersChange}
          onCreate={() => {
            setCreating(true);
          }}
          canCreate={canManagePricing}
        />
      )}
    </div>
  );
}
