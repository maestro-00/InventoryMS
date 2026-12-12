import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../button";
import { TextField } from "../forms/form-field";
import { ProblemSummary, toProblem } from "../forms/problem-summary";
import { LoadingState } from "../states/ui-state";
import {
  fetchProducts,
  type ProductRecord,
} from "../../../features/catalogue/products/api/products-api";

export function ProductSelector({
  selected,
  onChange,
  pageSize = 20,
}: {
  selected: ProductRecord | null;
  onChange: (product: ProductRecord | null) => void;
  pageSize?: number;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const products = useQuery({
    queryKey: ["product-selector", search, page, pageSize],
    queryFn: ({ signal }) => fetchProducts({ page, pageSize, search, signal }),
    placeholderData: (previous) => previous,
  });

  return (
    <section className="flex flex-col gap-3" aria-label="Product selector">
      <TextField
        label="Search products"
        type="search"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
      />
      {selected ? (
        <p role="status" aria-live="polite">
          Selected {selected.name}
        </p>
      ) : null}
      {products.isPending ? <LoadingState label="Loading products" /> : null}
      {products.isError ? <ProblemSummary problem={toProblem(products.error)} /> : null}
      {products.data ? (
        <>
          {products.data.items.length === 0 ? (
            <p role="status">No products match this search.</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Product results">
              {products.data.items.map((product) => (
                <li key={product.id}>
                  <Button
                    type="button"
                    variant="outline"
                    aria-pressed={selected?.id === product.id}
                    onClick={() => {
                      onChange(selected?.id === product.id ? null : product);
                    }}
                  >
                    {product.name} ({product.sku ?? "No SKU"})
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <nav className="flex items-center gap-2" aria-label="Product result pages">
            <Button
              type="button"
              variant="outline"
              disabled={page <= 1}
              onClick={() => {
                setPage((current) => current - 1);
              }}
            >
              Previous page
            </Button>
            <span>
              Page {products.data.page} of{" "}
              {Math.max(1, Math.ceil(products.data.totalCount / pageSize))}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={
                products.isPlaceholderData ||
                page >= Math.ceil(products.data.totalCount / pageSize)
              }
              onClick={() => {
                setPage((current) => current + 1);
              }}
            >
              Next page
            </Button>
          </nav>
        </>
      ) : null}
    </section>
  );
}
