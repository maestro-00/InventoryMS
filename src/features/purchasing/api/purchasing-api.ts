import { inventoryxOrigin } from "../../../shared/api/client/inventoryx-origin";
import { z } from "zod";
import { authorizedFetch } from "../../../shared/api/client/authorized-fetch";
import { readProblem } from "../../../shared/api/client/inventoryx-client";
import { ProblemError } from "../../../shared/api/errors/problem-error";
import { ResponseValidationError } from "../../../shared/api/errors/response-validation-error";
import {
  apiDecimalSchema,
  clampPageSize,
  uuidSchema,
} from "../../../shared/api/client/boundary-schema";

const origin = inventoryxOrigin;

function authedFetch(path: string, init?: RequestInit): Promise<Response> {
  return authorizedFetch(`${origin}${path}`, init);
}

export const PO_STATUSES = [
  "Draft",
  "Submitted",
  "AwaitingApproval",
  "Approved",
  "Sent",
  "PartiallyReceived",
  "Received",
  "ClosedShort",
  "Cancelled",
  "Rejected",
] as const;

export type PurchaseOrderStatus = (typeof PO_STATUSES)[number];

// ASP.NET serializes these enums as integers unless string-enum serialization is
// enabled. Accept both wire formats and normalize numeric values at the boundary.
const API_PO_STATUSES = [
  "Draft",
  "AwaitingApproval",
  "Sent",
  "PartiallyReceived",
  "FullyReceived",
  "Closed",
  "Cancelled",
] as const;
const API_PO_ORIGINS = ["Manual", "ReorderSuggestion", "LowStockAlert"] as const;

const purchaseOrderStatusSchema = z
  .union([
    z.string(),
    z
      .number()
      .int()
      .min(0)
      .max(API_PO_STATUSES.length - 1),
  ])
  .transform((value) =>
    typeof value === "number" ? (API_PO_STATUSES[value] ?? "Unknown") : value,
  );

const purchaseOrderOriginSchema = z
  .union([
    z.string(),
    z
      .number()
      .int()
      .min(0)
      .max(API_PO_ORIGINS.length - 1),
  ])
  .transform((value) => (typeof value === "number" ? API_PO_ORIGINS[value] : value));

export const supplierSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  paymentTerms: z.string().nullish(),
  leadTimeDays: z.number().int().nullish(),
  currency: z.string().nullish(),
});

export type SupplierRecord = z.infer<typeof supplierSchema>;

export const supplierInputSchema = z.object({
  name: z.string().min(1, "Enter a supplier name"),
  email: z.email().optional().or(z.literal("")),
  phone: z.string().optional(),
  paymentTerms: z.string().optional(),
  leadTimeDays: z.coerce.number().int().min(0).optional(),
  currency: z.string().optional(),
});

export type SupplierInput = z.infer<typeof supplierInputSchema>;

export const purchaseOrderLineSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  variantId: uuidSchema.nullish(),
  description: z.string(),
  orderedQty: apiDecimalSchema,
  receivedQty: apiDecimalSchema,
  damagedQty: apiDecimalSchema,
  unitCost: apiDecimalSchema,
});

const purchaseOrderBaseSchema = z.object({
  id: uuidSchema,
  supplierId: uuidSchema,
  deliverToLocationId: uuidSchema,
  status: purchaseOrderStatusSchema,
  origin: purchaseOrderOriginSchema,
  originReferenceId: uuidSchema.nullish(),
  requiredBy: z.string().nullish(),
  notes: z.string().nullish(),
  total: apiDecimalSchema,
  lines: z.array(purchaseOrderLineSchema).default([]),
  etag: z.string().optional(),
  rowVersion: z.string().nullish(),
});

export const purchaseOrderSchema = purchaseOrderBaseSchema.transform(
  ({ rowVersion, ...order }) => ({
    ...order,
    ...(order.etag || !rowVersion ? {} : { etag: `"${rowVersion}"` }),
  }),
);

export type PurchaseOrderRecord = z.infer<typeof purchaseOrderSchema>;

/** InventoryX expects PurchaseOrderOrigin as int (0=Manual, 1=ReorderSuggestion). */
function purchaseOrderOriginToApi(origin?: string): 0 | 1 | 2 {
  if (origin === "ReorderSuggestion") return 1;
  return 0;
}

const pagedOrdersSchema = z.object({
  items: z.array(purchaseOrderSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  totalCount: z.number().int(),
});

const purchasingReferenceSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  occurredAt: z.string(),
  status: z.string(),
});

const detailedOrderSchema = z
  .object({
    id: uuidSchema,
    supplierId: uuidSchema,
    supplierName: z.string(),
    deliverToLocationId: uuidSchema,
    locationName: z.string(),
    status: purchaseOrderStatusSchema,
    origin: purchaseOrderOriginSchema,
    originReferenceId: uuidSchema.nullish(),
    requiredBy: z.string().nullish(),
    notes: z.string().nullish(),
    total: apiDecimalSchema,
    version: z.string(),
    lines: z.array(
      purchaseOrderLineSchema.extend({
        outstandingQty: apiDecimalSchema,
        lineTotal: apiDecimalSchema,
      }),
    ),
    history: z.array(z.string()),
    allowedActions: z.array(z.string()),
    receipts: z.array(purchasingReferenceSchema),
    invoices: z.array(purchasingReferenceSchema),
  })
  .loose();

const goodsReceiptDetailSchema = z
  .object({
    id: uuidSchema,
    receiptNumber: z.string(),
    purchaseOrderId: uuidSchema,
    purchaseOrderNumber: z.string(),
    supplierId: uuidSchema,
    supplierName: z.string(),
    locationId: uuidSchema,
    locationName: z.string(),
    receivedAt: z.string(),
    receivedBy: z.string().nullish(),
    notes: z.string().nullish(),
    version: z.string(),
    lines: z.array(
      z.object({
        id: uuidSchema,
        purchaseOrderLineId: uuidSchema,
        productId: uuidSchema,
        productName: z.string(),
        variantId: uuidSchema.nullish(),
        batchId: uuidSchema.nullish(),
        batchNumber: z.string().nullish(),
        expiresAt: z.string().nullish(),
        receivedQty: apiDecimalSchema,
        damagedQty: apiDecimalSchema,
        acceptedQty: apiDecimalSchema,
        unitCost: apiDecimalSchema,
      }),
    ),
    invoices: z.array(purchasingReferenceSchema),
  })
  .loose();

const supplierInvoiceDetailSchema = z
  .object({
    id: uuidSchema,
    supplierId: uuidSchema,
    supplierName: z.string(),
    purchaseOrderId: uuidSchema.nullish(),
    purchaseOrderNumber: z.string().nullish(),
    invoiceNumber: z.string(),
    invoiceDate: z.string(),
    totalAmount: apiDecimalSchema,
    hasPriceVariance: z.boolean(),
    notes: z.string().nullish(),
    version: z.string(),
    lines: z.array(
      z.object({
        id: uuidSchema,
        productId: uuidSchema,
        productName: z.string(),
        variantId: uuidSchema.nullish(),
        quantity: apiDecimalSchema,
        unitPrice: apiDecimalSchema,
        orderedUnitCost: apiDecimalSchema.nullish(),
        varianceAmount: apiDecimalSchema,
        hasVariance: z.boolean(),
      }),
    ),
  })
  .loose();

const landedCostHistorySchema = z
  .object({
    id: uuidSchema,
    goodsReceiptId: uuidSchema,
    costType: z.string(),
    totalAmount: apiDecimalSchema,
    notes: z.string().nullish(),
    allocatedBy: z.string().nullish(),
    allocatedAt: z.string(),
    version: z.string(),
    lines: z.array(
      z.object({
        id: uuidSchema,
        goodsReceiptLineId: uuidSchema,
        productId: uuidSchema,
        allocatedAmount: apiDecimalSchema,
        unitCostBefore: apiDecimalSchema,
        unitCostAfter: apiDecimalSchema,
      }),
    ),
  })
  .loose();

function pagedSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    totalCount: z.number().int(),
  });
}

async function parsePurchasingResponse<T extends z.ZodType>(
  response: Response,
  schema: T,
  resource: string,
): Promise<z.infer<T>> {
  if (!response.ok) throw new ProblemError(await readProblem(response));
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) throw new ResponseValidationError(resource, parsed.error.issues);
  return parsed.data;
}

export async function fetchSuppliers(): Promise<SupplierRecord[]> {
  const response = await authedFetch("/api/v1/suppliers");
  if (!response.ok) throw new Error("Failed to load suppliers");
  const raw: unknown = await response.json();
  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && typeof raw === "object" && "items" in raw) {
    const candidate = raw.items;
    items = Array.isArray(candidate) ? candidate : [];
  }
  return z.array(supplierSchema).parse(items);
}

export async function createSupplier(input: SupplierInput): Promise<SupplierRecord> {
  const parsed = supplierInputSchema.parse(input);
  const response = await authedFetch("/api/v1/suppliers", {
    method: "POST",
    body: JSON.stringify({
      name: parsed.name,
      email: parsed.email || null,
      phone: parsed.phone || null,
    }),
  });
  if (!response.ok) throw new Error("Failed to create supplier");
  return supplierSchema.parse(await response.json());
}

export async function fetchSupplierProducts(supplierId: string) {
  const response = await authedFetch(`/api/v1/suppliers/${supplierId}/products`);
  if (!response.ok) throw new Error("Failed to load supplier products");
  return z
    .array(
      z.object({
        productId: uuidSchema,
        supplierCode: z.string().nullish(),
        lastPrice: apiDecimalSchema.nullish(),
      }),
    )
    .parse(await response.json());
}

export async function fetchSupplierOrders(supplierId: string) {
  const response = await authedFetch(`/api/v1/suppliers/${supplierId}/orders`);
  if (!response.ok) throw new Error("Failed to load supplier orders");
  const body: unknown = await response.json();
  if (Array.isArray(body))
    return z.array(purchaseOrderBaseSchema.partial({ lines: true })).parse(body);
  return [];
}

export async function fetchSupplierPerformance(supplierId: string) {
  const response = await authedFetch(`/api/v1/suppliers/${supplierId}/performance`);
  if (!response.ok) throw new Error("Failed to load supplier performance");
  return z
    .object({
      onTimeRate: z.number().nullish(),
      fillRate: z.number().nullish(),
      averageLeadTimeDays: z.number().nullish(),
    })
    .loose()
    .parse(await response.json());
}

export async function putSupplierProducts(
  supplierId: string,
  items: Array<{ productId: string; supplierCode?: string; price: number }>,
): Promise<void> {
  const response = await authedFetch(`/api/v1/suppliers/${supplierId}/products`, {
    method: "PUT",
    body: JSON.stringify(items),
  });
  if (!response.ok) throw new Error("Failed to save supplier products");
}

export async function fetchPurchaseOrders(
  query: {
    status?: string;
    supplierId?: string;
    overdue?: boolean;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<z.infer<typeof pagedOrdersSchema>> {
  const params = new URLSearchParams({
    page: String(Math.max(1, query.page ?? 1)),
    pageSize: String(clampPageSize(query.pageSize ?? 50)),
  });
  if (query.status) params.set("status", query.status);
  if (query.supplierId) params.set("supplierId", query.supplierId);
  if (query.overdue) params.set("overdue", "true");
  const response = await authedFetch(`/api/v1/purchase-orders?${params}`);
  if (!response.ok) {
    const problem = await readProblem(response);
    if (problem.title === "Request failed") {
      problem.title = `Could not load purchase orders (HTTP ${String(response.status)})`;
    }
    throw new ProblemError(problem);
  }
  const body: unknown = await response.json();
  if (Array.isArray(body)) {
    const items = z.array(purchaseOrderSchema).safeParse(body);
    if (!items.success) {
      throw new ResponseValidationError("purchase orders", items.error.issues);
    }
    return {
      items: items.data,
      page: 1,
      pageSize: body.length,
      totalCount: body.length,
    };
  }
  const orders = pagedOrdersSchema.safeParse(body);
  if (!orders.success) {
    throw new ResponseValidationError("purchase orders", orders.error.issues);
  }
  return orders.data;
}

/** Read an authorized saved order detail, including all lines, history, related records and current version. */
export async function fetchPurchaseOrderDetail(id: string) {
  const response = await authedFetch(`/api/v1/purchase-orders/${id}`);
  const detail = await parsePurchasingResponse(
    response,
    detailedOrderSchema,
    "purchase order detail",
  );
  return { ...detail, etag: `"${detail.version}"` };
}

export async function fetchPurchaseOrderReceipts(
  id: string,
  query: { page?: number; pageSize?: number } = {},
) {
  const params = new URLSearchParams({
    page: String(Math.max(1, query.page ?? 1)),
    pageSize: String(clampPageSize(query.pageSize ?? 50)),
  });
  const response = await authedFetch(
    `/api/v1/purchase-orders/${id}/receipts?${params}`,
  );
  return parsePurchasingResponse(
    response,
    pagedSchema(purchasingReferenceSchema),
    "purchase order receipts",
  );
}

export async function fetchGoodsReceiptDetail(id: string) {
  const response = await authedFetch(`/api/v1/goods-receipts/${id}`);
  const detail = await parsePurchasingResponse(
    response,
    goodsReceiptDetailSchema,
    "goods receipt detail",
  );
  return { ...detail, etag: `"${detail.version}"` };
}

export async function fetchSupplierInvoiceDetail(id: string) {
  const response = await authedFetch(`/api/v1/supplier-invoices/${id}`);
  const detail = await parsePurchasingResponse(
    response,
    supplierInvoiceDetailSchema,
    "supplier invoice detail",
  );
  return { ...detail, etag: `"${detail.version}"` };
}

export async function fetchSupplierInvoices(
  query: {
    purchaseOrderId?: string;
    supplierId?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const params = new URLSearchParams({
    page: String(Math.max(1, query.page ?? 1)),
    pageSize: String(clampPageSize(query.pageSize ?? 50)),
  });
  if (query.purchaseOrderId) params.set("purchaseOrderId", query.purchaseOrderId);
  if (query.supplierId) params.set("supplierId", query.supplierId);
  const response = await authedFetch(`/api/v1/supplier-invoices?${params}`);
  return parsePurchasingResponse(
    response,
    pagedSchema(supplierInvoiceDetailSchema),
    "supplier invoices",
  );
}

export async function fetchLandedCostHistory(
  goodsReceiptId: string,
  query: { page?: number; pageSize?: number } = {},
) {
  const params = new URLSearchParams({
    page: String(Math.max(1, query.page ?? 1)),
    pageSize: String(clampPageSize(query.pageSize ?? 50)),
  });
  const response = await authedFetch(
    `/api/v1/goods-receipts/${goodsReceiptId}/landed-costs?${params}`,
  );
  return parsePurchasingResponse(
    response,
    pagedSchema(landedCostHistorySchema),
    "landed cost history",
  );
}

export async function createPurchaseOrder(input: {
  supplierId: string;
  deliverToLocationId: string;
  origin?: string;
  notes?: string;
  lines: Array<{
    productId: string;
    description: string;
    orderedQty: string;
    unitCost: string;
  }>;
}): Promise<PurchaseOrderRecord> {
  const response = await authedFetch("/api/v1/purchase-orders", {
    method: "POST",
    body: JSON.stringify({
      supplierId: input.supplierId,
      deliverToLocationId: input.deliverToLocationId,
      origin: purchaseOrderOriginToApi(input.origin),
      notes: input.notes,
      lines: input.lines.map((line) => ({
        productId: line.productId,
        description: line.description,
        orderedQty: Number(line.orderedQty),
        unitCost: Number(line.unitCost),
      })),
    }),
  });
  if (!response.ok) {
    const problem = await readProblem(response, "POST");
    if (problem.title === "Request failed") {
      problem.title = `Could not create draft order (HTTP ${String(response.status)})`;
    }
    throw new ProblemError(problem);
  }
  const order = purchaseOrderSchema.safeParse(await response.json());
  if (!order.success) {
    throw new ResponseValidationError("draft order", order.error.issues);
  }
  return order.data;
}

export async function patchPurchaseOrder(
  id: string,
  input: { notes?: string | null },
  etag?: string,
): Promise<PurchaseOrderRecord> {
  const headers: HeadersInit = etag ? { "If-Match": etag } : {};
  const response = await authedFetch(`/api/v1/purchase-orders/${id}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(input),
  });
  if (response.status === 412)
    throw new Error("Purchase order was changed elsewhere (412)");
  if (!response.ok) throw new Error("Failed to update purchase order");
  const body = purchaseOrderSchema.parse(await response.json());
  return {
    ...body,
    etag: response.headers.get("ETag") ?? body.etag,
  };
}

export async function updatePurchaseOrderDraft(
  id: string,
  input: {
    supplierId: string;
    deliverToLocationId: string;
    requiredBy?: string | null;
    notes?: string | null;
    lines: Array<{
      productId: string;
      variantId?: string | null;
      description: string;
      orderedQty: string;
      unitCost: string;
    }>;
  },
  etag: string,
): Promise<PurchaseOrderRecord> {
  if (!etag || etag.startsWith("W/"))
    throw new Error("A current strong purchase-order version is required.");
  const response = await authedFetch(`/api/v1/purchase-orders/${id}`, {
    method: "PATCH",
    headers: { "If-Match": etag },
    body: JSON.stringify({
      supplierId: input.supplierId,
      deliverToLocationId: input.deliverToLocationId,
      requiredBy: input.requiredBy ?? null,
      notes: input.notes ?? null,
      lines: input.lines.map((line) => ({
        productId: line.productId,
        variantId: line.variantId ?? null,
        description: line.description,
        orderedQty: Number(line.orderedQty),
        unitCost: Number(line.unitCost),
      })),
    }),
  });
  if (response.status === 412)
    throw new Error("Purchase order changed. Reload and review before saving.");
  const result = await parsePurchasingResponse(
    response,
    purchaseOrderSchema,
    "updated purchase order",
  );
  const nextEtag = response.headers.get("ETag") ?? result.etag;
  return nextEtag ? { ...result, etag: nextEtag } : result;
}

export async function applyReorderSuggestions(input: {
  deliverToLocationId: string;
  selections: Array<{
    productId: string;
    supplierId: string;
    qty: number;
    unitCost: number;
  }>;
}): Promise<PurchaseOrderRecord[]> {
  const response = await authedFetch("/api/v1/reorder/suggestions/apply", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error("Failed to apply reorder suggestions");
  return z.array(purchaseOrderSchema).parse(await response.json());
}

async function postOrderAction(
  id: string,
  action: string,
  body?: unknown,
): Promise<PurchaseOrderRecord> {
  const init: RequestInit = { method: "POST" };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await authedFetch(`/api/v1/purchase-orders/${id}/${action}`, init);
  if (!response.ok) {
    if (response.status === 423) throw new Error("Approval required (423)");
    throw new Error(`Purchase order ${action} failed`);
  }
  return purchaseOrderSchema.parse(await response.json());
}

export const submitPurchaseOrder = (id: string) => postOrderAction(id, "submit");
export const approvePurchaseOrder = (id: string) => postOrderAction(id, "approve");
export const rejectPurchaseOrder = (id: string) => postOrderAction(id, "reject");
export const cancelPurchaseOrder = (id: string, reason: string) =>
  postOrderAction(id, "cancel", { reason });
export const closePurchaseOrderShort = (id: string, reason: string) =>
  postOrderAction(id, "close-short", { reason });

export async function sendPurchaseOrder(id: string): Promise<{ sent: boolean }> {
  const response = await authedFetch(`/api/v1/purchase-orders/${id}/send`, {
    method: "POST",
  });
  if (!response.ok) throw new Error("Failed to send purchase order");
  const body: unknown = await response.json().catch(() => ({ sent: true }));
  return z
    .object({ sent: z.boolean().optional() })
    .transform((row) => ({
      sent: row.sent ?? true,
    }))
    .parse(body);
}

export function purchaseOrderPdfUrl(id: string): string {
  return `${origin}/api/v1/purchase-orders/${id}/pdf`;
}

export async function recordGoodsReceipt(input: {
  purchaseOrderId: string;
  locationId: string;
  notes?: string;
  lines: Array<{
    purchaseOrderLineId: string;
    qtyReceived: number;
    qtyDamaged: number;
    unitCost: number;
    batchNumber?: string;
    expiresAt?: string;
    manufacturedAt?: string;
  }>;
}) {
  const response = await authedFetch(
    `/api/v1/purchase-orders/${input.purchaseOrderId}/receipts`,
    {
      method: "POST",
      body: JSON.stringify({
        locationId: input.locationId,
        notes: input.notes,
        lines: input.lines,
      }),
    },
  );
  if (!response.ok) throw new Error("Failed to record goods receipt");
  return z
    .object({
      id: uuidSchema,
      receiptNumber: z.string(),
      purchaseOrderId: uuidSchema,
      locationId: uuidSchema,
      purchaseOrderStatus: purchaseOrderStatusSchema,
      lines: z.array(z.record(z.string(), z.unknown())).default([]),
    })
    .parse(await response.json());
}

export async function recordSupplierInvoice(input: {
  supplierId: string;
  purchaseOrderId?: string;
  invoiceNumber: string;
  invoiceDate: string;
  lines: Array<{ productId: string; qty: number; unitPrice: number }>;
}) {
  const response = await authedFetch("/api/v1/supplier-invoices", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error("Failed to record supplier invoice");
  return z
    .object({
      id: uuidSchema,
      invoiceNumber: z.string(),
      hasPriceVariance: z.boolean(),
      lines: z
        .array(
          z.object({
            productId: uuidSchema,
            unitPrice: apiDecimalSchema,
            orderedUnitCost: apiDecimalSchema.nullish(),
            hasVariance: z.boolean(),
          }),
        )
        .default([]),
    })
    .parse(await response.json());
}

export async function allocateLandedCosts(input: {
  goodsReceiptId: string;
  costType: "Freight" | "Duty" | "Clearing" | "Insurance";
  totalAmount: number;
  notes?: string;
}) {
  const response = await authedFetch(
    `/api/v1/goods-receipts/${input.goodsReceiptId}/landed-costs`,
    {
      method: "POST",
      body: JSON.stringify({
        costType: input.costType,
        totalAmount: input.totalAmount,
        notes: input.notes,
      }),
    },
  );
  if (!response.ok) throw new Error("Failed to allocate landed costs");
  return z
    .object({
      goodsReceiptId: uuidSchema,
      lines: z
        .array(
          z.object({
            goodsReceiptLineId: uuidSchema,
            productId: uuidSchema,
            allocatedAmount: apiDecimalSchema,
            newUnitCost: apiDecimalSchema,
          }),
        )
        .default([]),
    })
    .parse(await response.json());
}

const operationIdSchema = z.object({
  result: z.unknown(),
  version: z.string(),
  operationId: uuidSchema,
});

async function guardedPurchasingWrite<T extends z.ZodType>(
  path: string,
  body: unknown,
  resultSchema: T,
  etag: string,
  idempotencyKey: string,
  resource: string,
) {
  if (!etag || etag.startsWith("W/"))
    throw new Error("A current strong record version is required.");
  if (!idempotencyKey.trim())
    throw new Error("An operation key is required to safely retry this write.");
  const response = await authedFetch(path, {
    method: "POST",
    headers: { "If-Match": etag, "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body),
  });
  const envelope = await parsePurchasingResponse(response, operationIdSchema, resource);
  const result = resultSchema.safeParse(envelope.result);
  if (!result.success) throw new ResponseValidationError(resource, result.error.issues);
  return {
    result: result.data,
    version: envelope.version,
    etag: `"${envelope.version}"`,
    operationId: envelope.operationId,
  };
}

const receiptWriteResultSchema = z.object({
  id: uuidSchema,
  receiptNumber: z.string(),
  purchaseOrderId: uuidSchema,
  locationId: uuidSchema,
  purchaseOrderStatus: purchaseOrderStatusSchema,
  lines: z.array(z.record(z.string(), z.unknown())).default([]),
});

const invoiceWriteResultSchema = z.object({
  id: uuidSchema,
  invoiceNumber: z.string(),
  hasPriceVariance: z.boolean(),
  lines: z
    .array(
      z.object({
        productId: uuidSchema,
        unitPrice: apiDecimalSchema,
        orderedUnitCost: apiDecimalSchema.nullish(),
        hasVariance: z.boolean(),
      }),
    )
    .default([]),
});

const landedCostWriteResultSchema = z.object({
  goodsReceiptId: uuidSchema,
  lines: z
    .array(
      z.object({
        goodsReceiptLineId: uuidSchema,
        productId: uuidSchema,
        allocatedAmount: apiDecimalSchema,
        newUnitCost: apiDecimalSchema,
      }),
    )
    .default([]),
});

/** Guarded writes require the caller to retain the same key and ETag until this exact operation is resolved. */
export function recordGoodsReceiptGuarded(
  input: Parameters<typeof recordGoodsReceipt>[0],
  etag: string,
  idempotencyKey: string,
) {
  return guardedPurchasingWrite(
    `/api/v2/purchase-orders/${input.purchaseOrderId}/receipts`,
    {
      locationId: input.locationId,
      notes: input.notes,
      lines: input.lines,
    },
    receiptWriteResultSchema,
    etag,
    idempotencyKey,
    "guarded goods receipt",
  );
}

export function closePurchaseOrderShortGuarded(
  id: string,
  reason: string,
  etag: string,
  idempotencyKey: string,
) {
  return guardedPurchasingWrite(
    `/api/v2/purchase-orders/${id}/close-short`,
    { reason },
    purchaseOrderSchema,
    etag,
    idempotencyKey,
    "guarded close-short",
  );
}

export function recordSupplierInvoiceGuarded(
  input: {
    supplierId: string;
    purchaseOrderId: string;
    invoiceNumber: string;
    invoiceDate: string;
    lines: Array<{ productId: string; qty: number; unitPrice: number }>;
  },
  etag: string,
  idempotencyKey: string,
) {
  return guardedPurchasingWrite(
    "/api/v2/supplier-invoices",
    input,
    invoiceWriteResultSchema,
    etag,
    idempotencyKey,
    "guarded supplier invoice",
  );
}

export function allocateLandedCostsGuarded(
  input: Parameters<typeof allocateLandedCosts>[0],
  etag: string,
  idempotencyKey: string,
) {
  return guardedPurchasingWrite(
    `/api/v2/goods-receipts/${input.goodsReceiptId}/landed-costs`,
    {
      costType: input.costType,
      totalAmount: input.totalAmount,
      notes: input.notes,
    },
    landedCostWriteResultSchema,
    etag,
    idempotencyKey,
    "guarded landed-cost allocation",
  );
}
