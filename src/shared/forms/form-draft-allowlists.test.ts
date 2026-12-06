import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
  it("declares every ordinary form kind in the recovery matrix contract", () => {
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

    const contract = readFileSync(
      resolve(process.cwd(), "../specs/002-improve-saas-ux/contracts/ui.md"),
      "utf8",
    );
    const matrixRows =
      contract
        .split("## Form Recovery Matrix")[1]
        ?.split("## State, error, draft and accessibility acceptance")[0]
        ?.split("\n")
        .filter((line) => line.startsWith("| "))
        .map((line) => line.split("|")[1]?.trim() ?? "") ?? [];
    const rowForForm: Record<keyof typeof FORM_DRAFT_ALLOWLISTS, string> = {
      product: "Product create/edit",
      category: "Category create/edit",
      location: "Location create/edit",
      openingStock: "Opening stock / adjustment / internal use / correction",
      stockAdjustment: "Opening stock / adjustment / internal use / correction",
      internalUse: "Opening stock / adjustment / internal use / correction",
      stockCorrection: "Opening stock / adjustment / internal use / correction",
      countLines: "Count line editing",
      transferDraft: "Transfer draft / receiving",
      transferReceiving: "Transfer draft / receiving",
      supplier: "Supplier / product mapping",
      supplierProductMapping: "Supplier / product mapping",
      purchaseOrder: "PO draft / goods receipt / close remaining",
      reorderSelection: "Reorder selection",
      goodsReceipt: "PO draft / goods receipt / close remaining",
      closeRemaining: "PO draft / goods receipt / close remaining",
      supplierInvoice: "Supplier invoice / landed costs",
      landedCosts: "Supplier invoice / landed costs",
      register: "Till create/edit / visual favourites",
      favourites: "Till create/edit / visual favourites",
      shiftOpening: "Shift opening / cash movement / closing",
      cashMovement: "Shift opening / cash movement / closing",
      shiftClosing: "Shift opening / cash movement / closing",
      staffInvitation: "Staff invitation / access edit",
      staffAccess: "Staff invitation / access edit",
      businessProfile: "Business profile / valuation / thresholds",
      businessPolicy: "Business profile / valuation / thresholds",
      receiptConfiguration: "Receipt configuration",
      reportSchedule: "Report schedule / notification preferences",
      notificationPreferences: "Report schedule / notification preferences",
      afterSaleSelection: "After-sale item selection",
      offlineResolution: "Rejected offline-sale resolution",
      stockConflictResolution: "Stock-conflict resolution",
    };
    for (const [formKind, row] of Object.entries(rowForForm)) {
      expect(matrixRows, `${formKind} must map to a contract row`).toContain(row);
    }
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
