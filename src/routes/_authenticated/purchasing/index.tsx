import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../shared/ui/tabs";
import { SupplierMaintenance } from "../../../features/purchasing/suppliers/supplier-list";
import { CreateOrdersFromReorder } from "../../../features/purchasing/reorder/create-orders";
import { PurchaseOrderWorkspace } from "../../../features/purchasing/orders/purchase-order-list";
import { GoodsReceiptForm } from "../../../features/purchasing/receipts/goods-receipt";
import { CloseShortForm } from "../../../features/purchasing/orders/close-short";
import { SupplierInvoiceForm } from "../../../features/purchasing/invoices/supplier-invoice-form";
import { LandedCostForm } from "../../../features/purchasing/landed-costs/landed-cost-form";
import {
  fetchSuppliers,
  type PurchaseOrderRecord,
} from "../../../features/purchasing/api/purchasing-api";
import { fetchLocations } from "../../../features/inventory/locations/api/locations-api";
import { inventoryxClient } from "../../../shared/api/client/inventoryx-client";
import { purchasingSearchSchema } from "../../../features/purchasing/purchasing-search";
import type { PurchasingSearch } from "../../../features/purchasing/purchasing-search";

export const Route = createFileRoute("/_authenticated/purchasing/")({
  validateSearch: purchasingSearchSchema,
  beforeLoad: ({ context }) => {
    const permissions = context.session?.permissions ?? [];
    if (
      !permissions.includes("ManagePurchasing") &&
      context.session?.role !== "Owner"
    ) {
      if (context.session?.role === "Cashier") {
        throw new Error("Purchasing requires ManagePurchasing");
      }
    }
  },
  component: PurchasingRouteComponent,
});

function PurchasingRouteComponent() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PurchasingPage
      routeSearch={search}
      onRouteSearchChange={(next) => {
        void navigate({
          search: (previous) => {
            const { status: _oldStatus, supplierId: _oldSupplier, ...rest } = previous;
            return { ...rest, ...next };
          },
        });
      }}
    />
  );
}

export function PurchasingPage({
  routeSearch = {},
  onRouteSearchChange,
}: {
  routeSearch?: PurchasingSearch;
  onRouteSearchChange?: (search: PurchasingSearch) => void;
} = {}) {
  const [localSearch, setLocalSearch] = useState<PurchasingSearch>(routeSearch);
  const search = onRouteSearchChange ? routeSearch : localSearch;
  const updateSearch = (next: PurchasingSearch) => {
    if (onRouteSearchChange) onRouteSearchChange(next);
    else setLocalSearch(next);
  };
  const suppliers = useQuery({
    queryKey: ["purchasing", "suppliers"],
    queryFn: fetchSuppliers,
  });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: () => fetchLocations(),
  });
  const products = useQuery({
    queryKey: ["products", "purchasing"],
    queryFn: async () => {
      const { data, response } = await inventoryxClient.GET("/api/v1/products");
      if (!response.ok) throw new Error("Failed to load products");
      const raw = data as unknown;
      if (raw && typeof raw === "object" && "items" in raw) {
        return (raw as { items: Array<{ id: string; name: string }> }).items;
      }
      return [];
    },
  });
  const [order, setOrder] = useState<PurchaseOrderRecord | null>(null);
  const [receipt, setReceipt] = useState<{ orderId: string; receiptId: string } | null>(
    null,
  );
  const receiptId =
    receipt !== null && order !== null && receipt.orderId === order.id
      ? receipt.receiptId
      : null;

  const locationOptions = (locations.data ?? []).map((location) => ({
    id: location.id,
    name: location.name,
  }));

  const supplierOptions = (suppliers.data ?? []).map((supplier) => ({
    id: supplier.id,
    name: supplier.name,
  }));

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Purchasing</h1>
      <Tabs
        value={search.tab ?? "suppliers"}
        onValueChange={(tab) => {
          updateSearch({ ...search, tab: tab as PurchasingSearch["tab"] });
        }}
      >
        <TabsList>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
          <TabsTrigger value="orders">Orders</TabsTrigger>
          <TabsTrigger value="receive">Receive</TabsTrigger>
          <TabsTrigger value="costs">Costs</TabsTrigger>
        </TabsList>

        <TabsContent value="suppliers">
          <SupplierMaintenance />
        </TabsContent>

        <TabsContent value="orders" className="flex flex-col gap-6">
          <CreateOrdersFromReorder locations={locationOptions} />
          <PurchaseOrderWorkspace
            suppliers={supplierOptions}
            locations={locationOptions}
            products={products.data ?? []}
            onSelectOrder={setOrder}
            {...(search.status ? { initialStatus: search.status } : {})}
            {...(search.supplierId ? { initialSupplierFilter: search.supplierId } : {})}
            onStatusChange={(status) => {
              const { status: _previousStatus, ...rest } = search;
              updateSearch(status ? { ...rest, status } : rest);
            }}
            onSupplierFilterChange={(supplierId) => {
              const { supplierId: _previousSupplier, ...rest } = search;
              updateSearch(supplierId ? { ...rest, supplierId } : rest);
            }}
          />
        </TabsContent>

        <TabsContent value="receive" className="flex flex-col gap-6">
          {order ? (
            <>
              <GoodsReceiptForm
                key={`${order.id}:${order.etag ?? ""}`}
                order={order}
                locationId={order.deliverToLocationId}
                onReceived={(receiptId, status, version, receivedLines) => {
                  setReceipt({ orderId: order.id, receiptId });
                  setOrder({
                    ...order,
                    status,
                    etag: `"${version}"`,
                    lines: order.lines.map((line) => {
                      const received = receivedLines.find(
                        (item) => item.purchaseOrderLineId === line.id,
                      );
                      return received
                        ? {
                            ...line,
                            receivedQty: String(
                              Number(line.receivedQty) + received.qtyReceived,
                            ),
                            damagedQty: String(
                              Number(line.damagedQty) + received.qtyDamaged,
                            ),
                          }
                        : line;
                    }),
                  });
                }}
              />
              <CloseShortForm
                order={order}
                onClosed={(closed) => {
                  setOrder(closed);
                }}
              />
            </>
          ) : (
            <p>Select a purchase order from the Orders tab to receive goods.</p>
          )}
        </TabsContent>

        <TabsContent value="costs" className="flex flex-col gap-6">
          {order ? (
            <SupplierInvoiceForm
              key={`${order.id}:${order.etag ?? ""}`}
              supplierId={order.supplierId}
              purchaseOrderId={order.id}
              productId={order.lines[0]?.productId ?? ""}
              orderedUnitCost={order.lines[0]?.unitCost ?? "0"}
              locationId={order.deliverToLocationId}
              {...(order.etag ? { baseVersion: order.etag } : {})}
              orderLines={order.lines.map((line) => ({
                productId: line.productId,
                description: line.description,
                orderedQty: line.orderedQty,
                unitCost: line.unitCost,
              }))}
            />
          ) : null}
          {receiptId ? (
            <LandedCostForm
              key={receiptId}
              goodsReceiptId={receiptId}
              {...(order?.deliverToLocationId
                ? { locationId: order.deliverToLocationId }
                : {})}
            />
          ) : null}
          {!order && !receiptId ? (
            <p>Receive goods first, then record supplier invoices and landed costs.</p>
          ) : null}
        </TabsContent>
      </Tabs>
    </main>
  );
}
