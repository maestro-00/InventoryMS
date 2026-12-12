import type { SessionSnapshot, Permission } from "../../src/shared/auth/access-policy";
import type { OfflineCart } from "../../src/features/offline-sync/offline-sale-repository";
import type {
  PartitionMeta,
  SnapshotProduct,
  SnapshotStock,
} from "../../src/shared/db/register-database";
import type {
  BillingPaymentIntent,
  BillingSubscription,
} from "../../src/features/billing/api/billing-queries";

/** Test data only. Keep identifiers aligned with UxJourneyFixture.cs. */
export function uxId(tenant: number, kind: number, index = 1): string {
  if (
    ![tenant, kind, index].every(Number.isSafeInteger) ||
    tenant < 1 ||
    tenant > 2 ||
    kind < 0 ||
    kind > 65535 ||
    index < 1 ||
    index > 0xffffffffffff
  ) {
    throw new RangeError("Invalid UX fixture identifier.");
  }
  return `${tenant.toString(16).padStart(8, "0")}-${kind.toString(16).padStart(4, "0")}-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

export const uxFixtureTime = "2026-12-03T12:00:00.000Z";

export function uxBillingCases(tenant = 1) {
  const normal: BillingSubscription = {
    id: uxId(tenant, 17),
    plan: "Professional",
    status: "Active",
    billingCycle: "Monthly",
    currentPeriodStart: "2026-12-02T12:00:00.000Z",
    currentPeriodEnd: "2027-01-01T12:00:00.000Z",
    usage: [],
    canPerformPaidMutations: true,
    failedChargeAttempts: 0,
  };
  const payment = (status: string, index: number): BillingPaymentIntent => ({
    intentId: uxId(tenant, 18, index + 1),
    status,
    pollAfterSeconds: 5,
    approvalMessage:
      status === "awaiting_approval"
        ? "Approve this test payment on your phone."
        : null,
  });
  return {
    normal,
    grace: {
      ...normal,
      status: "PastDue",
      graceExpiresAt: "2026-12-10T12:00:00.000Z",
      outstandingAmount: 499,
    },
    readOnly: {
      ...normal,
      status: "ReadOnly",
      readOnly: true,
      canPerformPaidMutations: false,
      readOnlyReason: "payment_overdue",
    },
    planLocked: { ...normal, plan: "Free" },
    payments: [
      "pending",
      "awaiting_approval",
      "failed",
      "succeeded",
      "cancelled",
      "superseded",
    ].map(payment),
  };
}
const allPermissions: Permission[] = [
  "Sell",
  "Refund",
  "Discount",
  "VoidSale",
  "ViewProfit",
  "ManageStock",
  "ManagePurchasing",
  "ManagePricing",
  "ManageUsers",
  "ViewReports",
  "ApproveAdjustments",
];

/** Mirrors the existing provider's six fixed bundles, including cashier Refund. */
export const uxRolePermissions = {
  Owner: allPermissions,
  Administrator: allPermissions,
  Manager: allPermissions.filter(
    (permission) => permission !== "ManagePricing" && permission !== "ManageUsers",
  ),
  Cashier: ["Sell", "Refund", "Discount"],
  StockClerk: ["ManageStock"],
  ReadOnly: ["ViewReports"],
} satisfies Record<string, Permission[]>;
export type UxRole = keyof typeof uxRolePermissions;
export const uxRoles = Object.keys(uxRolePermissions) as UxRole[];

export function uxSession(role: UxRole, tenant = 1): SessionSnapshot {
  return {
    userId: uxId(tenant, 10, uxRoles.indexOf(role) + 1),
    tenantId: uxId(tenant, 1),
    role,
    permissions: [...uxRolePermissions[role]],
    locationScope: [uxId(tenant, 2, 1), uxId(tenant, 2, 2)],
    expiresAt: "2030-12-03T12:00:00.000Z",
  };
}

export interface UxProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  sellingPrice: number;
  costPrice: number;
  unitOfMeasure: "Each";
  allowFractional: false;
  trackingMode: "Simple" | "Variant" | "Batch";
  status: "Active";
  variants: {
    id: string;
    sku: string;
    barcode: string;
    attributeValues: { Size: string };
  }[];
}

/** Lazy: no 100,000-product array is imported into a browser journey. */
export function* generateUxProducts(count = 100_000, tenant = 1): Generator<UxProduct> {
  if (!Number.isSafeInteger(count) || count < 1 || count > 100_000) {
    throw new RangeError("UX product count must be from 1 to 100,000.");
  }
  for (let index = 1; index <= count; index++) {
    yield {
      id: uxId(tenant, 3, index),
      name: `UX ${String(tenant)} product ${String(index).padStart(6, "0")}`,
      sku: `UX-${String(tenant)}-${String(index).padStart(6, "0")}`,
      barcode: `${String(tenant)}${String(index).padStart(12, "0")}`,
      sellingPrice: 10,
      costPrice: 6,
      unitOfMeasure: "Each",
      allowFractional: false,
      trackingMode: index === 2 ? "Variant" : index === 3 ? "Batch" : "Simple",
      status: "Active",
      variants:
        index === 2
          ? [
              {
                id: uxId(tenant, 4),
                sku: `UX-${String(tenant)}-VAR-M`,
                barcode: `${String(tenant)}999999999999`,
                attributeValues: { Size: "M" },
              },
            ]
          : [],
    };
  }
}

export function uxJourney(tenant = 1) {
  const tenantId = uxId(tenant, 1);
  const locationId = uxId(tenant, 2);
  const registerId = uxId(tenant, 6);
  const shiftId = uxId(tenant, 7);
  const saleId = uxId(tenant, 8);
  const countId = uxId(tenant, 11);
  const lines = [1, 2, 3].map((index) => ({
    id: uxId(tenant, 9, index),
    productId: uxId(tenant, 3, index),
    productName: `UX ${String(tenant)} product ${String(index).padStart(6, "0")}`,
    variantId: index === 2 ? uxId(tenant, 4) : null,
    batchId: index === 3 ? uxId(tenant, 5) : null,
    qty: 3,
    qtyReturned: index === 3 ? 1 : 0,
    unitPrice: 10,
    lineTotal: 30,
  }));
  return {
    tenantId,
    locationId,
    registerId,
    shiftId,
    deniedLocationId: uxId(tenant, 2, 3),
    foreignTenantId: uxId(tenant === 1 ? 2 : 1, 1),
    sale: {
      id: saleId,
      clientSaleId: uxId(tenant, 20),
      locationId,
      registerId,
      shiftId,
      cashierId: uxSession("Cashier", tenant).userId,
      status: "PartiallyReturned",
      lines,
      subtotal: 90,
      taxTotal: 0,
      grandTotal: 90,
      payments: [{ tender: "Cash", amount: 90 }],
    },
    count: {
      id: countId,
      locationId,
      status: "Counting",
      lines: lines.map((line, index) => ({
        id: uxId(tenant, 12, index + 1),
        productId: line.productId,
        variantId: line.variantId,
        batchId: line.batchId,
        expectedQty: 1000,
        countedQty: index === 0 ? 0 : null,
      })),
    },
    transfer: {
      id: uxId(tenant, 13),
      fromLocationId: locationId,
      toLocationId: uxId(tenant, 2, 2),
      status: "Dispatched",
      lines: lines.map((line, index) => ({
        id: uxId(tenant, 14, index + 1),
        productId: line.productId,
        variantId: line.variantId,
        batchId: line.batchId,
        qtyDispatched: 10,
        qtyReceived: null,
      })),
    },
    billingCases: ["normal", "grace", "readOnly", "planLocked"] as const,
    paymentCases: [
      "pending",
      "awaiting_approval",
      "failed",
      "succeeded",
      "cancelled",
      "superseded",
    ] as const,
    beyondFirstPageProductId: uxId(tenant, 3, 251),
    lastProductId: uxId(tenant, 3, 100_000),
  };
}

/** Eligible cash-sale inputs; completeOfflineSale must perform the real atomic write. */
export function uxOfflinePreparation(tenant = 1, now = new Date(uxFixtureTime)) {
  const journey = uxJourney(tenant);
  const productId = uxId(tenant, 3);
  const meta: PartitionMeta = {
    id: `${journey.tenantId}:${journey.registerId}`,
    tenantId: journey.tenantId,
    registerId: journey.registerId,
    shiftId: journey.shiftId,
    locked: false,
    readinessDeadline: new Date(now.getTime() + 3_600_000).toISOString(),
    preparedAt: now.toISOString(),
    watermark: "ux-fixture-v1",
    bundleVersion: "ux-fixture-v1",
  };
  const products: SnapshotProduct[] = [
    {
      id: productId,
      name: "UX cash product",
      sku: "UX-CASH",
      barcode: "1000000000001",
      sellingPrice: "10.0000",
      taxTreatmentId: null,
      allowFractional: false,
      trackingMode: "Simple",
      allowsDiscount: false,
      version: "1",
    },
  ];
  const stock: SnapshotStock[] = [
    {
      id: `${productId}::`,
      productId,
      variantId: null,
      batchId: null,
      qtyOnHand: "1000.0000",
      qtyInTransit: "0.0000",
      qtyQuarantine: "0.0000",
      version: "1",
    },
  ];
  const cart: OfflineCart = {
    lines: [
      {
        productId,
        name: "UX cash product",
        qty: "1.0000",
        unitPrice: "10.0000",
        taxComponentsJson: "[]",
        taxAmount: "0.0000",
        lineTotal: "10.0000",
      },
    ],
    payments: [{ tender: "Cash", amount: "10.0000" }],
    subtotal: "10.0000",
    discountTotal: "0.0000",
    taxTotal: "0.0000",
    grandTotal: "10.0000",
  };
  return {
    meta,
    products,
    stock,
    taxes: [],
    sales: Array.from({ length: 100 }, (_, index) => ({
      tenantId: journey.tenantId,
      registerId: journey.registerId,
      shiftId: journey.shiftId,
      occurredAt: new Date(now.getTime() + index * 1000).toISOString(),
      cart: structuredClone(cart),
    })),
  };
}
