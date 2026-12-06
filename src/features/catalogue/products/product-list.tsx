import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { hasPermission } from "../../../shared/auth/access-policy";
import { useSession } from "../../../shared/auth/session-context";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { Button } from "../../../shared/ui/button";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { EmptyState, LoadingState } from "../../../shared/ui/states/ui-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../shared/ui/table";
import { fetchCategories } from "../categories/api/categories-api";
import { flattenCategories } from "../categories/category-tree";
import { fetchProducts, PRODUCT_SORTS, type ProductQuery } from "./api/products-api";

export type ProductListFilters = Required<
  Pick<ProductQuery, "page" | "pageSize" | "sort">
> & {
  search: string;
  categoryId: string;
};

const DEFAULT_FILTERS: ProductListFilters = {
  search: "",
  categoryId: "",
  sort: "Name",
  page: 1,
  pageSize: 50,
};
const NOOP_FILTER_CHANGE = (_filters: ProductListFilters) => undefined;

export function ProductList({
  onCreate,
  canCreate = true,
  filters = DEFAULT_FILTERS,
  onFiltersChange = NOOP_FILTER_CHANGE,
}: {
  onCreate: () => void;
  canCreate?: boolean;
  filters?: ProductListFilters;
  onFiltersChange?: (filters: ProductListFilters) => void;
}) {
  const { session } = useSession();
  const showCost = session ? hasPermission(session, "ViewProfit") : false;
  const categories = useQuery({
    queryKey: ["categories", session?.tenantId ?? "anonymous"],
    queryFn: fetchCategories,
  });
  const products = useQuery({
    queryKey: ["products", session?.tenantId ?? "anonymous", filters],
    queryFn: ({ signal }) => fetchProducts({ ...filters, signal }),
    placeholderData: (previous) => previous,
  });
  const categoryOptions = useMemo(
    () => flattenCategories(categories.data ?? []),
    [categories.data],
  );

  if (products.isPending) return <LoadingState label="Loading products" />;
  if (products.isError && !products.data)
    return <ProblemSummary problem={toProblem(products.error)} />;

  const result = products.data;
  const hasFilters = filters.search !== "" || filters.categoryId !== "";

  return (
    <section className="flex flex-col gap-4" aria-label="Product catalogue">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Search products
          <input
            type="search"
            role="searchbox"
            aria-label="Search products"
            value={filters.search}
            className="min-h-touch rounded-md border bg-background px-3 py-2 text-foreground"
            onChange={(event) => {
              onFiltersChange({ ...filters, search: event.target.value, page: 1 });
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Category
          <select
            aria-label="Filter by category"
            value={filters.categoryId}
            className="min-h-touch rounded-md border bg-background px-3 py-2 text-foreground"
            onChange={(event) => {
              onFiltersChange({ ...filters, categoryId: event.target.value, page: 1 });
            }}
          >
            <option value="">All categories</option>
            {categoryOptions.map((category) => (
              <option key={category.id} value={category.id}>
                {`${"— ".repeat(category.depth)}${category.name}`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Sort products
          <select
            aria-label="Sort products"
            value={filters.sort}
            className="min-h-touch rounded-md border bg-background px-3 py-2 text-foreground"
            onChange={(event) => {
              onFiltersChange({
                ...filters,
                sort: event.target.value as ProductListFilters["sort"],
                page: 1,
              });
            }}
          >
            {PRODUCT_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {sort === "Sku"
                  ? "SKU"
                  : sort === "UpdatedAt"
                    ? "Recently updated"
                    : sort}
              </option>
            ))}
          </select>
        </label>
      </div>

      {products.isError ? <ProblemSummary problem={toProblem(products.error)} /> : null}
      {result.items.length === 0 ? (
        hasFilters ? (
          <div className="flex flex-col items-start gap-3" role="status">
            <p>No products match these filters.</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onFiltersChange({ ...filters, search: "", categoryId: "", page: 1 });
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : canCreate ? (
          <EmptyState
            title="No products yet. Add what you sell so it can be scanned at the till."
            actionLabel="Add your first product"
            onAction={onCreate}
          />
        ) : (
          <div role="status">
            No products have been added yet. Ask a catalogue manager to add products.
          </div>
        )
      ) : (
        <>
          <div className="relative">
            {products.isFetching ? (
              <p role="status" className="text-sm text-muted-foreground">
                Updating products…
              </p>
            ) : null}
            <Table>
              <caption className="sr-only">Products</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Selling price</TableHead>
                  {showCost ? <TableHead>Cost price</TableHead> : null}
                  <TableHead>Tracking</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell>
                      <Link
                        className="underline"
                        to="/catalogue/products"
                        search={{
                          search: filters.search,
                          categoryId: filters.categoryId,
                          sort: filters.sort,
                          page: filters.page,
                          productId: product.id,
                        }}
                      >
                        {product.name} details
                      </Link>
                    </TableCell>
                    <TableCell>{product.sku ?? "—"}</TableCell>
                    <TableCell>{formatGhanaMoney(product.sellingPrice)}</TableCell>
                    {showCost ? (
                      <TableCell>
                        {product.costPrice ? formatGhanaMoney(product.costPrice) : "—"}
                      </TableCell>
                    ) : null}
                    <TableCell>{product.trackingMode}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <nav className="flex items-center gap-3" aria-label="Product pages">
            <Button
              type="button"
              variant="outline"
              disabled={filters.page <= 1}
              onClick={() => {
                onFiltersChange({ ...filters, page: filters.page - 1 });
              }}
            >
              Previous page
            </Button>
            <span aria-live="polite">
              Page {result.page} of{" "}
              {Math.max(1, Math.ceil(result.totalCount / result.pageSize))}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={
                products.isPlaceholderData ||
                filters.page >=
                  Math.max(1, Math.ceil(result.totalCount / result.pageSize))
              }
              onClick={() => {
                onFiltersChange({ ...filters, page: filters.page + 1 });
              }}
            >
              Next page
            </Button>
          </nav>
        </>
      )}
    </section>
  );
}
