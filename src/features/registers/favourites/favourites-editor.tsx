import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { useSession } from "../../../shared/auth/session-context";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { Button } from "../../../shared/ui/button";
import { SelectField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import {
  fetchFavouritesLayout,
  saveFavouritesLayout,
  type FavouritesLayout,
} from "./api/favourites-api";

export function FavouritesEditor({
  registerId,
  locationId: recordLocationId,
}: {
  registerId: string;
  locationId?: string;
}) {
  const { session } = useSession();
  const activeLocationId = useActiveLocationId();
  const locationId =
    recordLocationId || activeLocationId || session?.locationScope[0] || "";
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const identity = useMemo(
    () => ({ formKind: "favourites" as const, recordId: registerId, locationId }),
    [registerId, locationId],
  );
  const draft = useSessionFormDraft({
    scope,
    identity,
    ready: Boolean(
      session &&
      registerId &&
      locationId &&
      (!session.locationScope.length ||
        session.locationScope.includes("*") ||
        session.locationScope.includes(locationId)),
    ),
  });
  const [pages, setPages] = useState<FavouritesLayout["pages"]>([]);
  const [activePageId, setActivePageId] = useState("");
  const [productIdToAdd, setProductIdToAdd] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");

  const products = useQuery({
    queryKey: ["registers", "favourite-products", locationId],
    queryFn: () => fetchProducts({ pageSize: 200 }),
    enabled: loaded,
  });

  const load = useMutation({
    mutationFn: () => fetchFavouritesLayout(registerId),
    onSuccess: (layout) => {
      const next = layout.pages.map((page) => ({
        ...page,
        productIds: [...page.productIds],
      }));
      setPages(next);
      setActivePageId((current) =>
        next.some((page) => page.id === current) ? current : (next[0]?.id ?? ""),
      );
      setLoaded(true);
      setMessage("");
    },
  });

  const save = useMutation({
    mutationFn: (layout: FavouritesLayout) => saveFavouritesLayout(registerId, layout),
    onSuccess: (saved) => {
      setPages(saved.pages);
      draft.clear();
      setMessage("Favourites layout saved.");
    },
  });

  const restoredPageId =
    loaded &&
    products.isSuccess &&
    typeof draft.values?.pageId === "string" &&
    pages.some((page) => page.id === draft.values?.pageId)
      ? draft.values.pageId
      : null;
  const visiblePages = useMemo(() => {
    const restoredValues = draft.values;
    const savedProductIds: unknown[] = Array.isArray(restoredValues?.productIds)
      ? restoredValues.productIds
      : [];
    if (!restoredPageId || !savedProductIds.length || !products.data) return pages;
    const currentProductIds = new Set(products.data.items.map((product) => product.id));
    return pages.map((page) =>
      page.id === restoredPageId
        ? {
            ...page,
            productIds: savedProductIds.filter(
              (id): id is string => typeof id === "string" && currentProductIds.has(id),
            ),
            ...(typeof restoredValues?.name === "string"
              ? { name: restoredValues.name }
              : {}),
          }
        : page,
    );
  }, [draft.values, pages, products.data, restoredPageId]);
  const effectiveActivePageId = restoredPageId ?? activePageId;
  const activePage =
    visiblePages.find((page) => page.id === effectiveActivePageId) ?? null;
  const catalogue = products.data?.items ?? [];
  const productName = (id: string) =>
    catalogue.find((item) => item.id === id)?.name ?? `Product ${id}`;

  function updateActivePage(productIds: string[]) {
    if (!activePage) return;
    setPages((current) =>
      current.map((page) =>
        page.id === activePage.id ? { ...page, productIds } : page,
      ),
    );
    draft.save({ pageId: activePage.id, name: activePage.name, productIds });
    setMessage("");
  }

  function moveProduct(index: number, offset: -1 | 1) {
    if (!activePage) return;
    const target = index + offset;
    if (target < 0 || target >= activePage.productIds.length) return;
    const productIds = [...activePage.productIds];
    const currentProductId = productIds[index];
    const targetProductId = productIds[target];
    if (!currentProductId || !targetProductId) return;
    productIds[index] = targetProductId;
    productIds[target] = currentProductId;
    updateActivePage(productIds);
  }

  const problem = toProblem(load.error ?? products.error ?? save.error);

  return (
    <section className="flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-semibold">Favourites layout</h1>
        <p>
          Choose a page, preview its product tiles, and arrange the grid for quick till
          access.
        </p>
      </header>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {message ? <p role="status">{message}</p> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved favourites layout.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard saved page changes
          </Button>
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          load.mutate();
        }}
        disabled={load.isPending}
        aria-busy={load.isPending}
      >
        {load.isPending ? "Loading layout…" : "Load layout"}
      </Button>

      {loaded && pages.length === 0 ? (
        <p>No favourite pages are configured for this till.</p>
      ) : null}
      {pages.length > 0 ? (
        <div
          role="tablist"
          aria-label="Favourite pages"
          className="flex flex-wrap gap-2"
        >
          {visiblePages.map((page) => (
            <button
              key={page.id}
              type="button"
              role="tab"
              aria-selected={activePageId === page.id}
              onClick={() => {
                setActivePageId(page.id);
              }}
              className="rounded border px-3 py-2"
            >
              {page.name}
            </button>
          ))}
        </div>
      ) : null}

      {activePage ? (
        <section aria-label={`${activePage.name} favourites`} className="space-y-4">
          <h2>{activePage.name} grid preview</h2>
          {products.isPending ? <p role="status">Loading catalogue products…</p> : null}
          {products.isError ? (
            <p role="alert">
              Catalogue products are unavailable. Reload before changing this page.
            </p>
          ) : null}
          {products.isSuccess ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <SelectField
                label="Product to add"
                value={productIdToAdd}
                options={[
                  { value: "", label: "Choose a product" },
                  ...catalogue
                    .filter((product) => !activePage.productIds.includes(product.id))
                    .map((product) => ({ value: product.id, label: product.name })),
                ]}
                onChange={(event) => {
                  setProductIdToAdd(event.target.value);
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!productIdToAdd}
                onClick={() => {
                  updateActivePage([...activePage.productIds, productIdToAdd]);
                  setProductIdToAdd("");
                }}
              >
                Add product
              </Button>
            </div>
          ) : null}
          <ul
            aria-label="Favourite products"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
          >
            {activePage.productIds.map((id, index) => (
              <li
                key={id}
                className="flex min-h-28 flex-col justify-between rounded-lg border bg-card p-3"
              >
                <span>{productName(id)}</span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={index === 0}
                    aria-label={`Move ${productName(id)} earlier`}
                    onClick={() => {
                      moveProduct(index, -1);
                    }}
                  >
                    Move earlier
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={index === activePage.productIds.length - 1}
                    aria-label={`Move ${productName(id)} later`}
                    onClick={() => {
                      moveProduct(index, 1);
                    }}
                  >
                    Move later
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Remove ${productName(id)}`}
                    onClick={() => {
                      updateActivePage(
                        activePage.productIds.filter((item) => item !== id),
                      );
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {activePage.productIds.length === 0 ? (
            <p>This page has no favourite products yet.</p>
          ) : null}
        </section>
      ) : null}

      {loaded ? (
        <Button
          type="button"
          onClick={() => {
            save.mutate({ pages });
          }}
          disabled={save.isPending || !products.isSuccess}
          aria-busy={save.isPending}
        >
          {save.isPending ? "Saving layout…" : "Save layout"}
        </Button>
      ) : null}
    </section>
  );
}
