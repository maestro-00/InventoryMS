import { z } from "zod";
import { inventoryxClient } from "../../../../shared/api/client/inventoryx-client";
import { parseResource, parseValue } from "../../../../shared/api/client/api-result";
import {
  apiDecimalSchema,
  apiQuantitySchema,
  toApiNullish,
  toApiNumber,
  uuidSchema,
} from "../../../../shared/api/client/boundary-schema";
import { quantityStringSchema } from "../../../../shared/money/decimal";

export const COUNT_SCOPES = ["Full", "Cycle", "Spot"] as const;

export const stockCountSummarySchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  scope: z.string(),
  status: z.string(),
  openedAt: z.string(),
  totalLines: z.number().int(),
  countedLines: z.number().int(),
  version: z.string(),
});

export const uncountedCountLineExampleSchema = z.object({
  lineId: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string().nullish(),
});

export const stockCountSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  scope: z.string(),
  status: z.string(),
  openedAt: z.string(),
  submittedAt: z.string().nullish(),
  approvedAt: z.string().nullish(),
  reviewerReason: z.string().nullish(),
  totalLines: z.number().int(),
  countedLines: z.number().int(),
  uncountedExamples: z.array(uncountedCountLineExampleSchema),
  version: z.string(),
});

export const countLineSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string().nullish(),
  sku: z.string().nullish(),
  barcode: z.string().nullish(),
  variantId: uuidSchema.nullish(),
  variantSku: z.string().nullish(),
  variantBarcode: z.string().nullish(),
  batchId: uuidSchema.nullish(),
  batchNumber: z.string().nullish(),
  expiresAt: z.string().nullish(),
  expectedQty: apiQuantitySchema,
  countedQty: apiQuantitySchema.nullish(),
  varianceQty: apiQuantitySchema,
  varianceValue: apiDecimalSchema,
});

const pagedSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    totalCount: z.number(),
    totalPages: z.number().int(),
    hasNext: z.boolean(),
    hasPrevious: z.boolean(),
  });

export type StockCountSummary = z.infer<typeof stockCountSummarySchema>;
export type StockCountRecord = z.infer<typeof stockCountSchema>;
export type StockCountLine = z.infer<typeof countLineSchema>;
export type PagedStockCountLines = z.infer<
  ReturnType<typeof pagedSchema<typeof countLineSchema>>
>;

export const openCountInputSchema = z.object({
  locationId: uuidSchema,
  scope: z.enum(COUNT_SCOPES),
  productIds: z.array(uuidSchema).default([]),
  categoryId: uuidSchema.optional(),
});

export type OpenCountInput = z.input<typeof openCountInputSchema>;

export async function listStockCounts(
  input: {
    locationId?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const outcome = await inventoryxClient.GET("/api/v2/counts", {
    params: {
      query: {
        ...(input.locationId ? { LocationId: input.locationId } : {}),
        ...(input.status ? { Status: input.status } : {}),
        page: input.page ?? 1,
        pageSize: input.pageSize ?? 50,
      },
    },
  });
  return parseValue(outcome, pagedSchema(stockCountSummarySchema), "Stock counts");
}

export async function openStockCount(
  input: OpenCountInput,
  idempotencyKey: string,
): Promise<{
  count: StockCountRecord;
  etag: string | undefined;
}> {
  const parsed = openCountInputSchema.parse(input);
  const outcome = await inventoryxClient.POST("/api/v2/counts", {
    body: {
      locationId: parsed.locationId,
      scope: parsed.scope,
      productIds: parsed.productIds,
      categoryId: toApiNullish(parsed.categoryId),
    },
    params: { header: { "Idempotency-Key": idempotencyKey } },
  });
  const { value, etag } = parseResource(outcome, stockCountSchema, "Stock count");
  return { count: value, etag };
}

export async function fetchStockCount(id: string): Promise<{
  count: StockCountRecord;
  etag: string | undefined;
}> {
  const outcome = await inventoryxClient.GET("/api/v2/counts/{id}", {
    params: { path: { id } },
  });
  const { value, etag } = parseResource(outcome, stockCountSchema, "Stock count");
  return { count: value, etag };
}

export async function fetchStockCountLines(
  id: string,
  input: {
    page?: number;
    pageSize?: number;
    search?: string;
    barcode?: string;
  } = {},
): Promise<PagedStockCountLines> {
  const outcome = await inventoryxClient.GET("/api/v2/counts/{id}/lines", {
    params: {
      path: { id },
      query: {
        page: input.page ?? 1,
        pageSize: input.pageSize ?? 50,
        ...(input.search ? { Search: input.search } : {}),
        ...(input.barcode ? { Barcode: input.barcode } : {}),
      },
    },
  });
  return parseValue(outcome, pagedSchema(countLineSchema), "Stock count lines");
}

export const updateCountLinesInputSchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: uuidSchema,
        countedQty: quantityStringSchema,
      }),
    )
    .min(1)
    .max(200),
});

export type UpdateCountLinesInput = z.input<typeof updateCountLinesInputSchema>;

export async function updateCountLines(
  id: string,
  input: UpdateCountLinesInput,
  etag: string,
): Promise<{ count: StockCountRecord; etag: string | undefined }> {
  const parsed = updateCountLinesInputSchema.parse(input);
  const outcome = await inventoryxClient.PUT("/api/v2/counts/{id}/lines", {
    params: { path: { id }, header: { "If-Match": etag } },
    body: {
      lines: parsed.lines.map((line) => ({
        lineId: line.lineId,
        countedQty: toApiNumber(line.countedQty),
      })),
    },
  });
  const { value, etag: nextEtag } = parseResource(
    outcome,
    stockCountSchema,
    "Stock count lines",
  );
  return { count: value, etag: nextEtag };
}

export async function submitStockCount(
  id: string,
  etag: string,
): Promise<{
  count: StockCountRecord;
  etag: string | undefined;
}> {
  const outcome = await inventoryxClient.POST("/api/v2/counts/{id}/submit", {
    params: { path: { id }, header: { "If-Match": etag } },
  });
  const { value, etag: nextEtag } = parseResource(
    outcome,
    stockCountSchema,
    "Submit count",
  );
  return { count: value, etag: nextEtag };
}

export async function approveStockCount(
  id: string,
  reason: string,
  etag: string,
  idempotencyKey: string,
): Promise<{ count: StockCountRecord; etag: string | undefined }> {
  const outcome = await inventoryxClient.POST("/api/v2/counts/{id}/approve", {
    params: {
      path: { id },
      header: { "If-Match": etag, "Idempotency-Key": idempotencyKey },
    },
    body: { reason },
  });
  const { value, etag: next } = parseResource(
    outcome,
    stockCountSchema,
    "Approve count",
  );
  return { count: value, etag: next };
}

export async function rejectStockCount(
  id: string,
  reason: string,
  etag: string,
): Promise<{ count: StockCountRecord; etag: string | undefined }> {
  const outcome = await inventoryxClient.POST("/api/v2/counts/{id}/reject", {
    params: { path: { id }, header: { "If-Match": etag } },
    body: { reason },
  });
  const { value, etag: next } = parseResource(
    outcome,
    stockCountSchema,
    "Reject count",
  );
  return { count: value, etag: next };
}
