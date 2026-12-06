import { z } from "zod";
import { inventoryxClient } from "../../../../shared/api/client/inventoryx-client";
import { parseResource, parseValue } from "../../../../shared/api/client/api-result";
import {
  apiDecimalSchema,
  apiQuantitySchema,
  toApiNullish,
  toApiNumber,
  utcInstantSchema,
  uuidSchema,
} from "../../../../shared/api/client/boundary-schema";
import { quantityStringSchema } from "../../../../shared/money/decimal";
import { saleSchema, type SaleRecord } from "../../sales/api/sales-api";
import {
  salePaymentInputSchema,
  type OnlineSaleRequest,
} from "../../checkout/online-checkout";

const DISPOSITIONS = ["ToStock", "Quarantine"] as const;
const REFUND_TENDERS = ["Original", "Cash"] as const;

export const returnLineInputSchema = z.object({
  saleLineId: uuidSchema,
  qty: quantityStringSchema,
  disposition: z.enum(DISPOSITIONS),
});

export const returnInputSchema = z.object({
  originalSaleId: uuidSchema,
  refundTender: z.enum(REFUND_TENDERS).default("Original"),
  authorizedBy: z.string().optional(),
  reason: z.string().optional(),
  lines: z.array(returnLineInputSchema).min(1),
});

export type ReturnInput = z.input<typeof returnInputSchema>;

export const exchangeInputSchema = returnInputSchema.extend({
  registerId: uuidSchema,
  shiftId: uuidSchema,
  newLines: z
    .array(
      z.object({
        productId: z.string().min(1),
        qty: quantityStringSchema,
        note: z.string().optional(),
      }),
    )
    .min(1),
  payments: z.array(salePaymentInputSchema),
});

export type ExchangeInput = z.input<typeof exchangeInputSchema>;

export const afterSaleReviewRequestSchema = z.object({
  saleId: uuidSchema,
  action: z.enum(["return", "exchange", "void"]),
  refundTender: z.enum(REFUND_TENDERS).default("Original"),
  reason: z.string().optional(),
  registerId: uuidSchema.optional(),
  shiftId: uuidSchema.optional(),
  lines: z
    .array(
      z.object({
        saleLineId: uuidSchema,
        quantity: quantityStringSchema,
        disposition: z.enum(DISPOSITIONS),
      }),
    )
    .default([]),
  replacementLines: z
    .array(
      z.object({
        productId: uuidSchema,
        variantId: uuidSchema.nullish(),
        quantity: quantityStringSchema,
      }),
    )
    .default([]),
  payments: z.array(salePaymentInputSchema).default([]),
});

export type AfterSaleReviewRequest = z.input<typeof afterSaleReviewRequestSchema>;

const afterSaleReviewLineSchema = z.object({
  saleLineId: uuidSchema,
  productId: uuidSchema,
  variantId: uuidSchema.nullish(),
  productName: z.string(),
  quantity: apiQuantitySchema,
  quantityReturnable: apiQuantitySchema,
  originalUnitPrice: apiDecimalSchema,
  originalTaxAmount: apiDecimalSchema,
  lineRefund: apiDecimalSchema,
  disposition: z.string(),
});

const afterSaleReplacementSchema = z.object({
  productId: uuidSchema,
  variantId: uuidSchema.nullish(),
  productName: z.string(),
  quantity: apiQuantitySchema,
  unitPrice: apiDecimalSchema,
  taxAmount: apiDecimalSchema,
  lineTotal: apiDecimalSchema,
  taxComponentsJson: z.string(),
});

export const afterSaleReviewSchema = z.object({
  saleId: uuidSchema,
  sourceVersion: z.string().min(1),
  action: z.enum(["return", "exchange", "void"]),
  expiresAtUtc: utcInstantSchema,
  reviewToken: z.string().min(1),
  reviewDigest: z.string().min(1),
  refundTotal: apiDecimalSchema,
  affectedTotal: apiDecimalSchema,
  replacementTotal: apiDecimalSchema,
  balanceDue: apiDecimalSchema,
  replacementLines: z.array(afterSaleReplacementSchema).default([]),
  approvalRequired: z.boolean(),
  lines: z.array(afterSaleReviewLineSchema).default([]),
});

export type AfterSaleReview = z.infer<typeof afterSaleReviewSchema> & { etag: string };

function toReviewedRequest(input: AfterSaleReviewRequest) {
  const parsed = afterSaleReviewRequestSchema.parse(input);
  return {
    saleId: parsed.saleId,
    action: parsed.action,
    refundTender: parsed.refundTender,
    reason: toApiNullish(parsed.reason),
    registerId: toApiNullish(parsed.registerId),
    shiftId: toApiNullish(parsed.shiftId),
    lines: parsed.lines.map((line) => ({
      saleLineId: line.saleLineId,
      quantity: toApiNumber(line.quantity),
      disposition: line.disposition,
    })),
    replacementLines: parsed.replacementLines.map((line) => ({
      productId: line.productId,
      variantId: toApiNullish(line.variantId),
      quantity: toApiNumber(line.quantity),
    })),
    payments: toSalePayments(parsed.payments),
  };
}

function parseReview(outcome: Parameters<typeof parseResource>[0]): AfterSaleReview {
  const parsed = parseResource(outcome, afterSaleReviewSchema, "After-sale review");
  if (!parsed.etag)
    throw new Error("The server did not return the reviewed sale version.");
  return { ...parsed.value, etag: parsed.etag };
}

export async function reviewReturn(
  input: AfterSaleReviewRequest,
  ifMatch: string,
): Promise<AfterSaleReview> {
  const request = toReviewedRequest({ ...input, action: "return" });
  return parseReview(
    await inventoryxClient.POST("/api/v2/returns/reviews", {
      headers: { "If-Match": ifMatch },
      body: request,
    }),
  );
}

export async function reviewExchange(
  input: AfterSaleReviewRequest,
  ifMatch: string,
): Promise<AfterSaleReview> {
  const request = toReviewedRequest({ ...input, action: "exchange" });
  return parseReview(
    await inventoryxClient.POST("/api/v2/returns/exchange-reviews", {
      headers: { "If-Match": ifMatch },
      body: request,
    }),
  );
}

export async function reviewVoid(
  saleId: string,
  reason: string,
  ifMatch: string,
): Promise<AfterSaleReview> {
  const outcome = await inventoryxClient.POST("/api/v2/sales/{id}/void-reviews", {
    params: { path: { id: saleId } },
    headers: { "If-Match": ifMatch },
    body: { reason },
  });
  return parseReview(outcome);
}

export async function commitReviewedReturn(input: {
  review: AfterSaleReviewRequest;
  reviewed: AfterSaleReview;
  idempotencyKey: string;
  approvalId?: string;
  reason?: string;
}): Promise<ReturnTransaction> {
  const request = afterSaleReviewRequestSchema.parse(input.review);
  const outcome = await inventoryxClient.POST("/api/v2/returns", {
    headers: {
      "If-Match": input.reviewed.etag,
      "Idempotency-Key": input.idempotencyKey,
    },
    body: {
      reviewId: input.reviewed.reviewToken,
      review: toReviewedRequest(request),
      approvalId: toApiNullish(input.approvalId),
      refundTender: request.refundTender,
      reason: toApiNullish(input.reason ?? request.reason),
    },
  });
  return parseValue(outcome, returnTransactionSchema, "Reviewed return");
}

export async function commitReviewedExchange(input: {
  review: AfterSaleReviewRequest;
  reviewed: AfterSaleReview;
  idempotencyKey: string;
  approvalId?: string;
  reason?: string;
}): Promise<ReturnTransaction> {
  const request = afterSaleReviewRequestSchema.parse(input.review);
  const outcome = await inventoryxClient.POST("/api/v2/returns/exchange", {
    headers: {
      "If-Match": input.reviewed.etag,
      "Idempotency-Key": input.idempotencyKey,
    },
    body: {
      reviewId: input.reviewed.reviewToken,
      review: toReviewedRequest(request),
      approvalId: toApiNullish(input.approvalId),
      refundTender: request.refundTender,
      reason: toApiNullish(input.reason ?? request.reason),
    },
  });
  return parseValue(outcome, returnTransactionSchema, "Reviewed exchange");
}

export async function commitReviewedVoid(input: {
  saleId: string;
  reason: string;
  reviewed: AfterSaleReview;
  idempotencyKey: string;
  approvalId?: string;
}): Promise<SaleRecord> {
  const outcome = await inventoryxClient.POST("/api/v2/sales/{id}/void", {
    params: { path: { id: input.saleId } },
    headers: {
      "If-Match": input.reviewed.etag,
      "Idempotency-Key": input.idempotencyKey,
    },
    body: {
      reviewId: input.reviewed.reviewToken,
      reason: input.reason,
      approvalId: toApiNullish(input.approvalId),
    },
  });
  return parseValue(outcome, saleSchema, "Reviewed void");
}

const returnLineSchema = z.object({
  id: uuidSchema,
  saleLineId: uuidSchema,
  productId: uuidSchema,
  variantId: uuidSchema.nullish(),
  qty: apiQuantitySchema,
  originalUnitPrice: apiDecimalSchema,
  originalTaxAmount: apiDecimalSchema,
  lineRefund: apiDecimalSchema,
  disposition: z.string(),
});

export const returnTransactionSchema = z.object({
  id: uuidSchema,
  operationId: uuidSchema.nullish(),
  originalSaleId: uuidSchema,
  exchangeSaleId: uuidSchema.nullish(),
  status: z.string(),
  authorizationRequired: z.boolean().default(false),
  authorizedBy: z.string().nullish(),
  refundTender: z.string(),
  refundTotal: apiDecimalSchema,
  occurredAt: utcInstantSchema,
  reason: z.string().nullish(),
  lines: z.array(returnLineSchema).default([]),
});

export type ReturnTransaction = z.infer<typeof returnTransactionSchema>;

function toReturnLines(lines: z.infer<typeof returnLineInputSchema>[]) {
  return lines.map((line) => ({
    saleLineId: line.saleLineId,
    qty: toApiNumber(line.qty),
    disposition: line.disposition,
  }));
}

function toSalePayments(payments: z.infer<typeof salePaymentInputSchema>[]) {
  return payments.map((payment) => ({
    tender: payment.tender,
    amount: toApiNumber(payment.amount),
    reference: toApiNullish(payment.reference),
  }));
}

export async function lookupSales(query: {
  receiptNumber?: string;
  search?: string;
}): Promise<SaleRecord[]> {
  const outcome = await inventoryxClient.GET("/api/v1/sales/lookup", {
    params: {
      query: {
        ...(query.receiptNumber ? { receiptNumber: query.receiptNumber } : {}),
        ...(query.search ? { search: query.search } : {}),
      },
    },
  });
  return parseValue(outcome, saleSchema.array(), "Sale lookup");
}

export async function createReturn(input: ReturnInput): Promise<ReturnTransaction> {
  const parsed = returnInputSchema.parse(input);
  const outcome = await inventoryxClient.POST("/api/v1/returns", {
    body: {
      originalSaleId: parsed.originalSaleId,
      refundTender: parsed.refundTender,
      authorizedBy: toApiNullish(parsed.authorizedBy),
      reason: toApiNullish(parsed.reason),
      lines: toReturnLines(parsed.lines),
    },
  });
  return parseValue(outcome, returnTransactionSchema, "Return");
}

export async function createExchange(input: ExchangeInput): Promise<ReturnTransaction> {
  const parsed = exchangeInputSchema.parse(input);
  const outcome = await inventoryxClient.POST("/api/v1/returns/exchange", {
    body: {
      originalSaleId: parsed.originalSaleId,
      authorizedBy: toApiNullish(parsed.authorizedBy),
      reason: toApiNullish(parsed.reason),
      lines: toReturnLines(parsed.lines),
      registerId: parsed.registerId,
      shiftId: parsed.shiftId,
      newLines: parsed.newLines.map((line) => ({
        productId: line.productId,
        qty: toApiNumber(line.qty),
        note: toApiNullish(line.note),
      })),
      payments: toSalePayments(parsed.payments),
    },
  });
  return parseValue(outcome, returnTransactionSchema, "Exchange");
}

export async function voidSale(saleId: string, reason: string): Promise<SaleRecord> {
  const outcome = await inventoryxClient.POST("/api/v1/sales/{id}/void", {
    params: { path: { id: saleId } },
    body: { reason },
  });
  return parseValue(outcome, saleSchema, "Voided sale");
}

export type { OnlineSaleRequest };
