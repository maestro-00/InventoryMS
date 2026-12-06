import { afterEach, describe, expect, it } from "vitest";
import {
  billingPaymentIntentStorageKey,
  billingRecoveryStorageKey,
  clearBillingRecoveryForIdentity,
  clearReconciledLegacyBillingRecovery,
  migrateLegacyBillingRecovery,
} from "./billing-recovery-storage";

const scope = { tenantId: "tenant-a", userId: "owner-a" };
const intentId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

afterEach(() => {
  sessionStorage.clear();
});

describe("billing recovery storage migration", () => {
  it("migrates only a validated intent ID and keeps legacy details until reconciliation", () => {
    const legacy = {
      key,
      methodKind: "card",
      expectedTotalAmount: 249,
      expectedCurrency: "GHS",
      intentId,
      status: "pending",
      providerToken: "drop-this-secret",
    };
    sessionStorage.setItem(
      `billing-recovery:${scope.tenantId}`,
      JSON.stringify(legacy),
    );
    sessionStorage.setItem("billing-payment-intent", intentId);

    expect(migrateLegacyBillingRecovery(scope)).toEqual({
      intentId,
      unresolvedLegacy: false,
    });
    expect(sessionStorage.getItem(billingPaymentIntentStorageKey(scope))).toBe(
      intentId,
    );
    expect(sessionStorage.getItem(billingRecoveryStorageKey(scope))).toBeNull();
    expect(sessionStorage.getItem(`billing-recovery:${scope.tenantId}`)).toBe(
      JSON.stringify(legacy),
    );
    expect(sessionStorage.getItem("billing-payment-intent")).toBe(intentId);
  });

  it("keeps a legacy attempt without an intent ID unresolved instead of making another charge possible", () => {
    sessionStorage.setItem(
      `billing-recovery:${scope.tenantId}`,
      JSON.stringify({
        key,
        methodKind: "card",
        expectedTotalAmount: 249,
        expectedCurrency: "GHS",
      }),
    );
    expect(migrateLegacyBillingRecovery(scope)).toEqual({
      intentId: null,
      unresolvedLegacy: true,
    });
  });

  it("clears only matching legacy references after terminal reconciliation", () => {
    sessionStorage.setItem("billing-payment-intent", intentId);
    sessionStorage.setItem(
      `billing-recovery:${scope.tenantId}`,
      JSON.stringify({ key, methodKind: "card", intentId }),
    );
    clearReconciledLegacyBillingRecovery(scope, intentId);
    expect(sessionStorage.getItem("billing-payment-intent")).toBeNull();
    expect(sessionStorage.getItem(`billing-recovery:${scope.tenantId}`)).toBeNull();
  });

  it("clears old references when that identity scope is torn down", () => {
    sessionStorage.setItem("billing-payment-intent", intentId);
    sessionStorage.setItem(
      `billing-recovery:${scope.tenantId}`,
      JSON.stringify({ key, methodKind: "card" }),
    );
    clearBillingRecoveryForIdentity(scope);
    expect(sessionStorage.getItem("billing-payment-intent")).toBeNull();
    expect(sessionStorage.getItem(`billing-recovery:${scope.tenantId}`)).toBeNull();
  });
});
