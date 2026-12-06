import { describe, expect, it } from "vitest";
import { FORM_DRAFT_ALLOWLISTS, sanitizeFormDraft } from "./form-draft-registry";

const forbiddenFields = [
  "password",
  "pin",
  "otp",
  "twoFactorCode",
  "secret",
  "accessToken",
  "refreshToken",
  "authorizationUrl",
  "approvalId",
  "reviewToken",
  "grantToken",
  "computedTotal",
  "trustedStockTotal",
  "uploadedFile",
  "cart",
  "offlineSaleEnvelope",
];

describe("operational form draft allowlists", () => {
  it("declares all supported ordinary form kinds", () => {
    expect(Object.keys(FORM_DRAFT_ALLOWLISTS).sort()).toEqual(
      [
        "product",
        "category",
        "location",
        "openingStock",
        "stockAdjustment",
        "internalUse",
        "stockCorrection",
        "countLines",
        "transferDraft",
        "transferReceiving",
        "supplier",
        "supplierProductMapping",
        "purchaseOrder",
        "reorderSelection",
        "goodsReceipt",
        "closeRemaining",
        "supplierInvoice",
        "landedCosts",
        "register",
        "favourites",
        "shiftOpening",
        "cashMovement",
        "shiftClosing",
        "staffInvitation",
        "staffAccess",
        "businessProfile",
        "businessPolicy",
        "receiptConfiguration",
        "reportSchedule",
        "notificationPreferences",
        "afterSaleSelection",
        "offlineResolution",
        "stockConflictResolution",
      ].sort(),
    );
  });

  it("filters every submitted object through its field allowlist", () => {
    for (const [formKind, allowed] of Object.entries(FORM_DRAFT_ALLOWLISTS)) {
      const source: Record<string, unknown> = {};
      for (const field of allowed) source[field] = `safe:${field}`;
      for (const field of forbiddenFields) source[field] = `must-not-persist:${field}`;
      source.unknownFutureField = "must-not-persist";
      const saved = sanitizeFormDraft(
        formKind as keyof typeof FORM_DRAFT_ALLOWLISTS,
        source,
      );

      expect(Object.keys(saved).sort()).toEqual([...allowed].sort());
      for (const field of forbiddenFields) expect(saved).not.toHaveProperty(field);
      expect(saved).not.toHaveProperty("unknownFutureField");
    }
  });

  it("keeps payment, account, security, POS-cart, and offline-ledger state outside the registry", () => {
    for (const excluded of [
      "login",
      "registration",
      "paymentAuthorization",
      "managerApproval",
      "securityEnrollment",
      "posCart",
      "offlineSale",
      "uploadedFile",
    ]) {
      expect(FORM_DRAFT_ALLOWLISTS).not.toHaveProperty(excluded);
    }
  });

  it("strips review and trusted-total fields nested inside an allowed selection", () => {
    const clean = sanitizeFormDraft("afterSaleSelection", {
      sourceSaleId: "sale-1",
      selectedLines: [
        { lineId: "line-1", quantity: 1, reviewToken: "secret", refundTotal: 99 },
      ],
    });

    expect(clean).toEqual({
      sourceSaleId: "sale-1",
      selectedLines: [{ lineId: "line-1", quantity: 1 }],
    });
  });
});
