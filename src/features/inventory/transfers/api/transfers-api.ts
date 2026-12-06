import { z } from "zod";
import { inventoryxClient } from "../../../../shared/api/client/inventoryx-client";
import { parseResource, parseValue } from "../../../../shared/api/client/api-result";
import {
  clampPageSize,
  toApiNullish,
  toApiNumber,
  uuidSchema,
} from "../../../../shared/api/client/boundary-schema";
import { quantityStringSchema } from "../../../../shared/money/decimal";

const transferLineSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  variantId: uuidSchema.nullish(),
  batchId: uuidSchema.nullish(),
  quantityDispatched: z.number(),
  cumulativeQuantityReceived: z.number(),
  outstandingQuantity: z.number(),
});

const transferDetailSchema = z.object({
  id: uuidSchema,
  fromLocationId: uuidSchema,
  toLocationId: uuidSchema,
  status: z.string(),
  protocolVersion: z.string(),
  version: z.string(),
  discrepancyReason: z.string().nullish(),
  finalShortage: z.boolean(),
  legacySummary: z.boolean(),
  createdAt: z.string(),
  lines: z.array(transferLineSchema),
});

const transferSummarySchema = z.object({
  id: uuidSchema,
  fromLocationId: uuidSchema,
  toLocationId: uuidSchema,
  status: z.string(),
  protocolVersion: z.string(),
  version: z.string(),
  finalShortage: z.boolean(),
  createdAt: z.string(),
  lineCount: z.number(),
  totalDispatched: z.number(),
  totalReceived: z.number(),
  totalOutstanding: z.number(),
});

const transferReceiptLineSchema = z.object({
  transferLineId: uuidSchema,
  productId: uuidSchema,
  variantId: uuidSchema.nullish(),
  batchId: uuidSchema.nullish(),
  quantityReceived: z.number(),
  outstandingQuantityAfter: z.number(),
  discrepancyReason: z.string().nullish(),
});

export const transferReceiptSchema = z.object({
  id: uuidSchema,
  operationId: uuidSchema,
  clientOperationId: z.string(),
  receivedAt: z.string(),
  receivedBy: z.string().nullish(),
  discrepancyReason: z.string().nullish(),
  isFinal: z.boolean(),
  finalShortage: z.boolean(),
  expectedTransferVersion: z.string(),
  resultingTransferVersion: z.string(),
  lines: z.array(transferReceiptLineSchema),
});

const pagedSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    totalCount: z.number().int(),
    totalPages: z.number().int().optional(),
    hasNext: z.boolean().optional(),
    hasPrevious: z.boolean().optional(),
  });

export type TransferLineRecord = z.infer<typeof transferLineSchema>;
export type TransferRecord = z.infer<typeof transferDetailSchema>;
export type TransferSummary = z.infer<typeof transferSummarySchema>;
export type TransferReceipt = z.infer<typeof transferReceiptSchema>;
export type Paged<T> = {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages?: number | undefined;
  hasNext?: boolean | undefined;
  hasPrevious?: boolean | undefined;
};

const transferCache = new Map<string, TransferRecord>();
const outstandingOperationKeys = new Map<string, string>();
const operationKey = (scope: string, supplied?: string) => {
  if (supplied) return supplied;
  const existing = outstandingOperationKeys.get(scope);
  if (existing) return existing;
  const key = crypto.randomUUID();
  outstandingOperationKeys.set(scope, key);
  return key;
};

function saveRecord(value: TransferRecord, etag?: string): TransferRecord {
  const record = { ...value, version: etag ?? `"${value.version}"` };
  transferCache.set(record.id, record);
  return record;
}

function parseTransfer(
  outcome: Parameters<typeof parseResource<TransferRecord>>[0],
  label: string,
) {
  const parsed = parseResource(outcome, transferDetailSchema, label);
  return saveRecord(parsed.value, parsed.etag);
}

export const createTransferInputSchema = z.object({
  fromLocationId: uuidSchema,
  toLocationId: uuidSchema,
  lines: z
    .array(
      z.object({
        productId: uuidSchema,
        quantity: quantityStringSchema,
        variantId: uuidSchema.optional(),
        batchId: uuidSchema.optional(),
      }),
    )
    .min(1),
});
export type CreateTransferInput = z.input<typeof createTransferInputSchema>;

export async function createTransfer(
  input: CreateTransferInput,
  idempotencyKey?: string,
): Promise<TransferRecord> {
  const parsed = createTransferInputSchema.parse(input);
  const scope = `create:${parsed.fromLocationId}:${parsed.toLocationId}:${JSON.stringify(parsed.lines)}`;
  const key = operationKey(scope, idempotencyKey);
  const outcome = await inventoryxClient.POST("/api/v2/transfers", {
    params: { header: { "Idempotency-Key": key } },
    body: {
      fromLocationId: parsed.fromLocationId,
      toLocationId: parsed.toLocationId,
      lines: parsed.lines.map((line) => ({
        productId: line.productId,
        quantity: toApiNumber(line.quantity),
        variantId: toApiNullish(line.variantId),
        batchId: toApiNullish(line.batchId),
      })),
    },
  });
  const record = parseTransfer(outcome, "Create transfer");
  outstandingOperationKeys.delete(scope);
  return record;
}

export async function fetchTransfers(
  query: {
    status?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<Paged<TransferSummary>> {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const pageSize = clampPageSize(query.pageSize ?? 50);
  const outcome = await inventoryxClient.GET("/api/v2/transfers", {
    params: {
      query: { page, pageSize, ...(query.status ? { Status: query.status } : {}) },
    },
  });
  return parseValue(outcome, pagedSchema(transferSummarySchema), "Transfers");
}

export async function fetchTransfer(id: string): Promise<TransferRecord> {
  const outcome = await inventoryxClient.GET("/api/v2/transfers/{id}", {
    params: { path: { id } },
  });
  return parseTransfer(outcome, "Transfer detail");
}

export async function dispatchTransfer(
  id: string,
  version?: string,
  idempotencyKey?: string,
): Promise<TransferRecord> {
  const expected = version ?? (await fetchTransfer(id)).version;
  const scope = `dispatch:${id}:${expected}`;
  const key = operationKey(scope, idempotencyKey);
  const outcome = await inventoryxClient.POST("/api/v2/transfers/{id}/dispatch", {
    params: { path: { id }, header: { "If-Match": expected, "Idempotency-Key": key } },
  });
  const record = parseTransfer(outcome, "Dispatch transfer");
  outstandingOperationKeys.delete(scope);
  return record;
}

export async function cancelTransfer(
  id: string,
  version?: string,
  idempotencyKey?: string,
): Promise<TransferRecord> {
  const expected = version ?? (await fetchTransfer(id)).version;
  const scope = `cancel:${id}:${expected}`;
  const key = operationKey(scope, idempotencyKey);
  const outcome = await inventoryxClient.POST("/api/v2/transfers/{id}/cancel", {
    params: { path: { id }, header: { "If-Match": expected, "Idempotency-Key": key } },
  });
  const record = parseTransfer(outcome, "Cancel transfer");
  outstandingOperationKeys.delete(scope);
  return record;
}

export const receiveTransferInputSchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: uuidSchema,
        quantityReceived: quantityStringSchema,
        discrepancyReason: z.string().optional(),
      }),
    )
    .min(1),
  isFinal: z.boolean().default(false),
  discrepancyReason: z.string().optional(),
});
export type ReceiveTransferInput = z.input<typeof receiveTransferInputSchema>;

export async function receiveTransfer(
  id: string,
  input: ReceiveTransferInput,
  version?: string,
  idempotencyKey?: string,
): Promise<TransferRecord> {
  const parsed = receiveTransferInputSchema.parse(input);
  const expected = version ?? (await fetchTransfer(id)).version;
  const scope = `receipt:${id}:${expected}:${JSON.stringify(parsed)}`;
  const key = operationKey(scope, idempotencyKey);
  const outcome = await inventoryxClient.POST("/api/v2/transfers/{id}/receipts", {
    params: { path: { id }, header: { "If-Match": expected, "Idempotency-Key": key } },
    body: {
      lines: parsed.lines.map((line) => ({
        lineId: line.lineId,
        quantityReceived: toApiNumber(line.quantityReceived),
        discrepancyReason: toApiNullish(line.discrepancyReason),
      })),
      isFinal: parsed.isFinal,
      discrepancyReason: toApiNullish(parsed.discrepancyReason),
    },
  });
  const record = parseTransfer(outcome, "Receive transfer");
  outstandingOperationKeys.delete(scope);
  return record;
}

export async function fetchTransferReceipts(
  id: string,
  query: { page?: number; pageSize?: number } = {},
): Promise<Paged<TransferReceipt>> {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const pageSize = clampPageSize(query.pageSize ?? 50);
  const outcome = await inventoryxClient.GET("/api/v2/transfers/{id}/receipts", {
    params: { path: { id }, query: { TransferId: id, page, pageSize } },
  });
  return parseValue(outcome, pagedSchema(transferReceiptSchema), "Transfer receipts");
}
