import { memo, useEffect, useState } from "react";
import Decimal from "decimal.js";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { fetchStock } from "../../inventory/opening-stock/api/opening-stock-api";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import type { CartProduct } from "../cart/cart-store";

interface SearchChoice {
  product: CartProduct;
  label: string;
  availability: string;
}

function variantName(values: Record<string, string>) {
  const parts = Object.entries(values).map(([name, value]) => `${name}: ${value}`);
  return parts.length > 0 ? parts.join(" · ") : "Variant";
}

function totalStock(levels: Array<{ qtyOnHand: string }>) {
  return levels
    .reduce((sum, level) => sum.plus(level.qtyOnHand), new Decimal(0))
    .toString();
}

export const ProductSearch = memo(function ProductSearch({
  onAdd,
}: {
  onAdd: (product: CartProduct) => void;
}) {
  const locationId = useActiveLocationId();
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<SearchChoice[]>([]);
  const [searchError, setSearchError] = useState(false);
  const [searchPending, setSearchPending] = useState(false);
  const open = term.trim() !== "" && results.length > 0;

  useEffect(() => {
    const query = term.trim();
    if (query === "") {
      setResults([]);
      setSearchError(false);
      setSearchPending(false);
      return;
    }
    let active = true;
    setResults([]);
    setSearchError(false);
    setSearchPending(true);
    const handle = window.setTimeout(() => {
      void (async () => {
        try {
          const page = await fetchProducts({ search: query, pageSize: 20 });
          const choices = await Promise.all(
            page.items.map(async (record): Promise<SearchChoice[]> => {
              const stock: Array<{
                variantId?: string | null | undefined;
                qtyOnHand: string;
              }> = [];
              let stockKnown = Boolean(locationId);
              if (locationId) {
                try {
                  let page = 1;
                  let pageSize = 200;
                  let totalCount = 0;
                  do {
                    const result = await fetchStock({
                      locationId,
                      productId: record.id,
                      page,
                      pageSize: 200,
                    });
                    stock.push(...result.items);
                    totalCount = result.totalCount;
                    pageSize = result.pageSize;
                    page += 1;
                  } while ((page - 1) * pageSize < totalCount);
                } catch {
                  // Keep the product selectable when the stock summary is unavailable.
                  stockKnown = false;
                }
              }
              const baseStock = totalStock(
                stock.filter((level) => level.variantId == null),
              );
              const baseProduct: CartProduct = {
                productId: record.id,
                productName: record.name,
                ...(record.barcode ? { barcode: record.barcode } : {}),
                allowFractional: record.allowFractional,
                catalogUnitPrice: record.sellingPrice,
                ...(record.taxTreatmentCode
                  ? { taxTreatmentCode: record.taxTreatmentCode }
                  : {}),
                status: record.status,
              };
              if (record.trackingMode !== "Variant" || record.variants.length === 0) {
                return [
                  {
                    product: baseProduct,
                    label: record.name,
                    availability: !locationId
                      ? "Select a location to check stock"
                      : stockKnown
                        ? `${baseStock} on hand`
                        : "Stock could not be checked",
                  },
                ];
              }
              return record.variants.map((variant) => {
                const label = variantName(variant.attributeValues);
                const barcode = variant.barcode ?? record.barcode;
                const available = totalStock(
                  stock.filter((level) => level.variantId === variant.id),
                );
                return {
                  product: {
                    ...baseProduct,
                    variantId: variant.id,
                    variantLabel: label,
                    ...(barcode ? { barcode } : {}),
                    catalogUnitPrice: variant.sellingPrice ?? record.sellingPrice,
                  },
                  label: `${record.name} · ${label}`,
                  availability: !locationId
                    ? "Select a location to check stock"
                    : stockKnown
                      ? `${available} on hand`
                      : "Stock could not be checked",
                };
              });
            }),
          );
          if (active) setResults(choices.flat());
        } catch {
          if (active) {
            setResults([]);
            setSearchError(true);
          }
        } finally {
          if (active) setSearchPending(false);
        }
      })();
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(handle);
    };
  }, [term, locationId]);

  const visible = term.trim() === "" ? [] : results;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="product-search">Search products</label>
      <input
        id="product-search"
        role="combobox"
        aria-label="Search products"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="product-search-results"
        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
        }}
      />
      {visible.length > 0 ? (
        <div id="product-search-results" role="listbox" className="rounded-md border">
          {visible.map((choice) => (
            <button
              key={`${choice.product.productId}:${choice.product.variantId ?? "base"}`}
              type="button"
              role="option"
              aria-selected={false}
              className="flex w-full flex-col px-3 py-2 text-left hover:bg-accent"
              onClick={() => {
                onAdd(choice.product);
                setTerm("");
                setResults([]);
              }}
            >
              <span>{choice.label}</span>
              <span className="text-sm text-muted-foreground">
                {choice.availability}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {term.trim() !== "" && !searchPending && searchError ? (
        <p role="alert">
          Product search could not load. Check the connection and try again.
        </p>
      ) : null}
      {term.trim() !== "" && !searchPending && !searchError && visible.length === 0 ? (
        <p role="status">
          No matching products. Scan the barcode or ask a manager to add the product.
        </p>
      ) : null}
    </div>
  );
});
