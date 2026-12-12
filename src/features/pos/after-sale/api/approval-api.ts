import { z } from "zod";
import { inventoryxClient } from "../../../../shared/api/client/inventoryx-client";
import { parseValue } from "../../../../shared/api/client/api-result";
import {
  toApiNullish,
  toApiNumber,
  utcInstantSchema,
  uuidSchema,
} from "../../../../shared/api/client/boundary-schema";
import {
  afterSaleReviewRequestSchema,
  type AfterSaleReviewRequest,
} from "./after-sale-api";

const approvalResponseSchema = z
  .object({
    status: z.enum(["approved", "two_factor_required"]),
    challengeId: uuidSchema.optional(),
    approvalId: uuidSchema.optional(),
    expiresAt: utcInstantSchema.optional(),
  })
  .superRefine((response, context) => {
    if (response.status === "two_factor_required" && !response.challengeId) {
      context.addIssue({
        code: "custom",
        message: "Approval challenge ID is missing.",
        path: ["challengeId"],
      });
    }
    if (response.status === "approved" && !response.approvalId) {
      context.addIssue({
        code: "custom",
        message: "Verified approval ID is missing.",
        path: ["approvalId"],
      });
    }
  });

export type ApprovalResponse = z.infer<typeof approvalResponseSchema>;

export interface RequestApprovalInput {
  reviewId: string;
  review: AfterSaleReviewRequest;
  operationKind: "return" | "exchange" | "void";
  idempotencyKey: string;
  managerEmail: string;
  password: string;
  twoFactorCode?: string;
}

function toApprovalReview(input: AfterSaleReviewRequest) {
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
    payments: parsed.payments.map((payment) => ({
      tender: payment.tender,
      amount: toApiNumber(payment.amount),
      reference: toApiNullish(payment.reference),
    })),
  };
}

export async function requestApproval(
  input: RequestApprovalInput,
): Promise<ApprovalResponse> {
  const outcome = await inventoryxClient.POST("/api/v2/approvals", {
    body: {
      reviewId: input.reviewId,
      review: toApprovalReview(input.review),
      operationKind: input.operationKind,
      idempotencyKey: input.idempotencyKey,
      managerEmail: input.managerEmail,
      password: input.password,
      twoFactorCode: toApiNullish(input.twoFactorCode),
    },
  });
  return parseValue(outcome, approvalResponseSchema, "Manager approval");
}

export async function verifyApproval(
  challengeId: string,
  twoFactorCode: string,
): Promise<ApprovalResponse> {
  const outcome = await inventoryxClient.POST(
    "/api/v2/approvals/{challengeId}/verify",
    {
      params: { path: { challengeId } },
      body: { twoFactorCode },
    },
  );
  return parseValue(outcome, approvalResponseSchema, "Verified manager approval");
}
