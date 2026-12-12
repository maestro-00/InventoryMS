import { describe, expect, it } from "vitest";
import { authSessionFixture } from "../../../tests/fixtures/domain";
import { accessContextQueryKey, accessContextSchema } from "./access-context";

const valid = {
  userId: authSessionFixture.userId,
  tenantId: authSessionFixture.tenantId,
  role: "Cashier",
  permissions: ["Sell"],
  allowedLocationIds: authSessionFixture.locationScope,
  permissionRevision: "role-revision-1",
  entitlementRevision: "entitlement-revision-1",
  effectiveFeatures: { purchaseOrders: false, batchExpiry: true },
  requiredPlanLabels: { purchaseOrders: "Professional" },
  accessMode: "normal",
  operationalDeadlineUtc: null,
};

describe("staff-safe access context", () => {
  it("accepts authoritative scope, revisions, feature flags, and safe deadlines", () => {
    expect(accessContextSchema.parse(valid)).toMatchObject({
      role: "Cashier",
      permissions: ["Sell"],
      effectiveFeatures: { purchaseOrders: false },
    });
  });

  it("rejects financial or payment details at the access boundary", () => {
    expect(
      accessContextSchema.safeParse({ ...valid, outstandingAmount: 249 }).success,
    ).toBe(false);
    expect(
      accessContextSchema.safeParse({ ...valid, paymentMethod: "**** 4242" }).success,
    ).toBe(false);
  });

  it("partitions the access cache by current tenant and permission revision", () => {
    const key = accessContextQueryKey({
      tenantId: authSessionFixture.tenantId,
      role: "Cashier",
      permissions: ["Sell"],
    });
    expect(key).toContain(authSessionFixture.tenantId);
    expect(key).toContain("Cashier:Sell");
    expect(key).toContain("access-context");
  });
});
