import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import {
  createSupplier,
  fetchSupplierOrders,
  fetchSupplierPerformance,
  fetchSupplierProducts,
  fetchSuppliers,
  putSupplierProducts,
  supplierInputSchema,
} from "../api/purchasing-api";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";

export function SupplierMaintenance() {
  const queryClient = useQueryClient();
  const suppliers = useQuery({
    queryKey: ["purchasing", "suppliers"],
    queryFn: fetchSuppliers,
  });
  const [leadTimeDays, setLeadTimeDays] = useState("3");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const session = sessionManager.getSnapshot();
  const draftLocationId = session?.locationScope[0] ?? "";
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: draftLocationId,
    }),
    [session?.userId, session?.tenantId, draftLocationId],
  );
  const supplierDraftIdentity = useMemo(
    () => ({
      formKind: "supplier" as const,
      recordId: "new-supplier",
      locationId: draftLocationId,
    }),
    [draftLocationId],
  );
  const supplierDraft = useSessionFormDraft({
    scope: draftScope,
    identity: supplierDraftIdentity,
    ready: Boolean(session),
  });
  const [name, setName] = useState(
    typeof supplierDraft.values?.name === "string" ? supplierDraft.values.name : "",
  );
  const [email, setEmail] = useState(
    typeof supplierDraft.values?.email === "string" ? supplierDraft.values.email : "",
  );
  const [phone, setPhone] = useState(
    typeof supplierDraft.values?.phone === "string" ? supplierDraft.values.phone : "",
  );
  const [paymentTerms, setPaymentTerms] = useState(
    typeof supplierDraft.values?.paymentTerms === "string"
      ? supplierDraft.values.paymentTerms
      : "Net 30",
  );
  const [currency, setCurrency] = useState(
    typeof supplierDraft.values?.currency === "string"
      ? supplierDraft.values.currency
      : "GHS",
  );

  const create = useMutation({
    mutationFn: createSupplier,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["purchasing", "suppliers"] });
      setName("");
      setEmail("");
      setPhone("");
      supplierDraft.clear();
    },
  });

  const products = useQuery({
    queryKey: ["purchasing", "supplier-products", selectedId],
    queryFn: () => {
      if (!selectedId) throw new Error("Supplier id is required");
      return fetchSupplierProducts(selectedId);
    },
    enabled: Boolean(selectedId),
  });
  const orders = useQuery({
    queryKey: ["purchasing", "supplier-orders", selectedId],
    queryFn: () => {
      if (!selectedId) throw new Error("Supplier id is required");
      return fetchSupplierOrders(selectedId);
    },
    enabled: Boolean(selectedId),
  });
  const performance = useQuery({
    queryKey: ["purchasing", "supplier-performance", selectedId],
    queryFn: () => {
      if (!selectedId) throw new Error("Supplier id is required");
      return fetchSupplierPerformance(selectedId);
    },
    enabled: Boolean(selectedId),
  });
  const catalog = useQuery({
    queryKey: ["purchasing", "supplier-product-catalog"],
    queryFn: () => fetchProducts({ pageSize: 200 }),
    enabled: Boolean(selectedId),
  });
  const mappingDraftIdentity = useMemo(
    () => ({
      formKind: "supplierProductMapping" as const,
      recordId: selectedId ?? "no-supplier",
      locationId: draftLocationId,
    }),
    [selectedId, draftLocationId],
  );
  const mappingDraft = useSessionFormDraft({
    scope: draftScope,
    identity: mappingDraftIdentity,
    ready: Boolean(session && selectedId),
  });
  const pendingMapping =
    mappingDraft.values?.supplierId === selectedId &&
    Array.isArray(mappingDraft.values.productMappings)
      ? (mappingDraft.values.productMappings.find(
          (entry) =>
            typeof entry === "object" &&
            entry !== null &&
            (entry as Record<string, unknown>).pending === true,
        ) as Record<string, unknown> | undefined)
      : undefined;
  const [productId, setProductId] = useState(
    typeof pendingMapping?.productId === "string" ? pendingMapping.productId : "",
  );
  const [supplierCode, setSupplierCode] = useState(
    typeof pendingMapping?.supplierCode === "string" ? pendingMapping.supplierCode : "",
  );
  const [productPrice, setProductPrice] = useState(
    typeof pendingMapping?.price === "number" ||
      typeof pendingMapping?.price === "string"
      ? String(pendingMapping.price)
      : "",
  );
  const saveProducts = useMutation({
    mutationFn: (
      items: Array<{ productId: string; supplierCode?: string; price: number }>,
    ) => {
      if (!selectedId) throw new Error("Choose a supplier first");
      return putSupplierProducts(selectedId, items);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["purchasing", "supplier-products", selectedId],
      });
      mappingDraft.clear();
      setProductId("");
      setSupplierCode("");
      setProductPrice("");
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = supplierInputSchema.safeParse({
      name,
      email,
      phone,
      paymentTerms,
      leadTimeDays,
      currency,
    });
    if (!parsed.success) return;
    create.mutate(parsed.data);
  }

  const problem = toProblem(create.error ?? suppliers.error);

  return (
    <section aria-label="Suppliers" className="space-y-4">
      <h2>Suppliers</h2>
      {supplierDraft.status === "restored" ? (
        <p role="status">Recovered your unsaved supplier details.</p>
      ) : null}
      {supplierDraft.status === "stale" ? (
        <div role="alert">
          <p>{supplierDraft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={supplierDraft.clear}>
            Discard stale supplier draft
          </Button>
        </div>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      <form className="grid gap-3 md:grid-cols-2" onSubmit={submit} noValidate>
        <TextField
          label="Supplier name"
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            supplierDraft.save({
              name: e.target.value,
              email,
              phone,
              paymentTerms,
              currency,
            });
          }}
        />
        <TextField
          label="Email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            supplierDraft.save({
              name,
              email: e.target.value,
              phone,
              paymentTerms,
              currency,
            });
          }}
        />
        <TextField
          label="Phone"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            supplierDraft.save({
              name,
              email,
              phone: e.target.value,
              paymentTerms,
              currency,
            });
          }}
        />
        <TextField
          label="Payment terms"
          value={paymentTerms}
          onChange={(e) => {
            setPaymentTerms(e.target.value);
            supplierDraft.save({
              name,
              email,
              phone,
              paymentTerms: e.target.value,
              currency,
            });
          }}
        />
        <TextField
          label="Lead time (days)"
          inputMode="numeric"
          value={leadTimeDays}
          onChange={(e) => {
            setLeadTimeDays(e.target.value);
          }}
        />
        <TextField
          label="Currency"
          value={currency}
          onChange={(e) => {
            setCurrency(e.target.value);
            supplierDraft.save({
              name,
              email,
              phone,
              paymentTerms,
              currency: e.target.value,
            });
          }}
        />
        <Button type="submit" disabled={create.isPending}>
          Save supplier
        </Button>
      </form>
      <ul className="space-y-2">
        {(suppliers.data ?? []).map((supplier) => (
          <li key={supplier.id}>
            <button
              type="button"
              onClick={() => {
                setSelectedId(supplier.id);
              }}
            >
              {supplier.name}
            </button>
          </li>
        ))}
      </ul>
      {selectedId ? (
        <div className="space-y-3" aria-label="Supplier detail">
          <h3>Supplier products and history</h3>
          {mappingDraft.status === "restored" ? (
            <p role="status">Recovered your unsaved supplier product mapping.</p>
          ) : null}
          {mappingDraft.status === "stale" ? (
            <div role="alert">
              <p>{mappingDraft.storageWarning}</p>
              <Button type="button" variant="outline" onClick={mappingDraft.clear}>
                Discard stale mapping
              </Button>
            </div>
          ) : null}
          {performance.data ? (
            <p>
              On-time {performance.data.onTimeRate ?? "—"} · fill{" "}
              {performance.data.fillRate ?? "—"} · lead{" "}
              {performance.data.averageLeadTimeDays ?? "—"} days
            </p>
          ) : null}
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              const price = Number(productPrice);
              if (!productId || !Number.isFinite(price) || price < 0) return;
              const existing = products.data ?? [];
              saveProducts.mutate([
                ...existing
                  .filter((row) => row.productId !== productId)
                  .map((row) => ({
                    productId: row.productId,
                    ...(row.supplierCode ? { supplierCode: row.supplierCode } : {}),
                    price: Number(row.lastPrice ?? 0),
                  })),
                {
                  productId,
                  ...(supplierCode.trim() ? { supplierCode: supplierCode.trim() } : {}),
                  price,
                },
              ]);
            }}
          >
            <label className="grid gap-1">
              Catalog product
              <select
                aria-label="Catalog product"
                value={productId}
                onChange={(event) => {
                  setProductId(event.target.value);
                  mappingDraft.save({
                    supplierId: selectedId,
                    productMappings: [
                      {
                        pending: true,
                        productId: event.target.value,
                        supplierCode,
                        price: productPrice,
                      },
                    ],
                  });
                }}
                required
              >
                <option value="">Choose a product</option>
                {(catalog.data?.items ?? []).map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              label="Supplier product code"
              value={supplierCode}
              onChange={(event) => {
                setSupplierCode(event.target.value);
                mappingDraft.save({
                  supplierId: selectedId,
                  productMappings: [
                    {
                      pending: true,
                      productId,
                      supplierCode: event.target.value,
                      price: productPrice,
                    },
                  ],
                });
              }}
            />
            <TextField
              label="Supplier unit price"
              type="number"
              min="0"
              step="0.01"
              value={productPrice}
              onChange={(event) => {
                setProductPrice(event.target.value);
                mappingDraft.save({
                  supplierId: selectedId,
                  productMappings: [
                    {
                      pending: true,
                      productId,
                      supplierCode,
                      price: event.target.value,
                    },
                  ],
                });
              }}
              required
            />
            <Button type="submit" disabled={saveProducts.isPending || !selectedId}>
              Save supplier product
            </Button>
          </form>
          {saveProducts.error ? (
            <ProblemSummary problem={toProblem(saveProducts.error)} />
          ) : null}
          <ul>
            {(products.data ?? []).map((row) => (
              <li key={row.productId}>
                {row.productId} · {row.supplierCode ?? "no code"} ·{" "}
                {row.lastPrice ?? "—"}
              </li>
            ))}
          </ul>
          <h4>Order history</h4>
          <ul>
            {(orders.data ?? []).map((order) => (
              <li key={order.id}>
                {order.id} · {order.status}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export { SupplierMaintenance as SupplierList };
