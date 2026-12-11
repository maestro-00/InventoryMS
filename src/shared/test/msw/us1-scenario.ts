import { http, HttpResponse } from "msw";

/**
 * A stateful in-memory stand-in for InventoryX covering the User Story 1 journey. It is
 * only mounted when `VITE_API_MOCKING=true`, which the end-to-end suite sets so the
 * journey can run without a live provider. It is not a substitute for provider
 * verification: totals, tax, and stock are computed here only to keep the walkthrough
 * coherent.
 */

const TENANT_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const LOCATION_ID = "33333333-3333-4333-8333-333333333333";
const LOCATION_B_ID = "34333333-3333-4333-8333-333333333333";
const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";
const RICE_ID = "45444444-4444-4444-8444-444444444444";
const OIL_ID = "46444444-4444-4444-8444-444444444444";
const CATEGORY_ID = "77777777-7777-4777-8777-777777777777";
const REGISTER_ID = "88888888-8888-4888-8888-888888888888";
const SHIFT_ID = "99999999-9999-4999-8999-999999999999";
const SALE_ID = "a9999999-9999-4999-8999-999999999999";
const RECEIPT_ID = "e9999999-9999-4999-8999-999999999999";
const NOTIFICATION_TYPES = [
  "LowStock",
  "OutOfStock",
  "ExpiringStock",
  "PoReceived",
  "PoOverdue",
  "TransferAwaitingReceipt",
  "LargeDiscount",
  "LargeRefund",
  "TillVariance",
  "UnusualVoids",
  "NegativeStock",
  "BillingFailure",
  "StockConflict",
  "DailyDigest",
  "WeeklyDigest",
];
const NOTIFICATION_CHANNELS = ["InApp", "Email", "Push", "Sms"];
const notificationTypeNumber = (value: string) =>
  Math.max(0, NOTIFICATION_TYPES.indexOf(value));
const notificationChannelNumber = (value: string) =>
  Math.max(0, NOTIFICATION_CHANNELS.indexOf(value));
let mockLoginRole = "Owner";
let uxLargeCatalogEnabled = false;

function stressCatalogProduct(index: number): Record<string, unknown> {
  const number = index + 1;
  return {
    id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
    name: `Stress product ${String(number)}`,
    description: null,
    sku: `STRESS-${String(number).padStart(6, "0")}`,
    barcode: `900${String(number).padStart(10, "0")}`,
    categoryId: CATEGORY_ID,
    unitOfMeasure: "Each",
    allowFractional: false,
    sellingPrice: 10,
    costPrice: 6,
    taxTreatmentCode: "GH-STD",
    trackingMode: "Simple",
    status: "Active",
    reorderPoint: null,
    reorderQuantity: null,
    leadTimeDays: null,
    variantAttributes: [],
    variants: [],
  };
}

export function setMockLoginRole(role: "Owner" | "Staff"): void {
  mockLoginRole = role;
}

function accessToken(role = "Owner"): string {
  const claims = {
    sub: USER_ID,
    tenantId: TENANT_ID,
    role,
    permissions: [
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
    ],
    locationScope: [LOCATION_ID],
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return `header.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.signature`;
}

interface ScenarioState {
  checklist: Record<string, boolean>;
  locations: {
    id: string;
    name: string;
    address: string;
    kind: string;
    isActive: boolean;
  }[];
  registers: { id: string; locationId: string; name: string; isActive: boolean }[];
  shifts: Record<string, unknown>[];
  shiftCashMovements: Record<string, unknown>[];
  products: Record<string, unknown>[];
  qtyOnHand: number;
  qtyInTransit: number;
  stockVersion: string;
  sales: Record<string, unknown>[];
  afterSaleOperations: Record<string, Record<string, unknown>>;
  held: Record<string, unknown>[];
  favouritesJson: string;
  movements: Record<string, unknown>[];
  transfers: Record<string, unknown>[];
  v2Transfers: Array<Record<string, unknown>>;
  v2Receipts: Record<string, Record<string, unknown>[]>;
  v2Counts: Array<Record<string, unknown>>;
  counts: Record<string, unknown>[];
  pendingAdjustmentId: string | null;
  suppliers: Array<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
  }>;
  supplierProducts: Array<{
    productId: string;
    supplierCode: string | null;
    lastPrice: number | null;
  }>;
  purchaseOrders: Array<{
    id: string;
    supplierId: string;
    deliverToLocationId: string;
    status: string;
    origin: string;
    originReferenceId: string | null;
    requiredBy: string | null;
    notes: string | null;
    total: number;
    etag?: string;
    lines: Array<{
      id: string;
      productId: string;
      variantId: string | null;
      description: string;
      orderedQty: number;
      receivedQty: number;
      damagedQty: number;
      unitCost: number;
    }>;
  }>;
  goodsReceipts: Array<{
    id: string;
    receiptNumber: string;
    purchaseOrderId: string;
    locationId: string;
    purchaseOrderStatus: string;
    lines: Array<Record<string, unknown>>;
  }>;
  notifications: Array<{
    id: string;
    type: string;
    channel: string;
    title: string;
    message: string | null;
    occurrences: number;
    isRead: boolean;
    lastRaisedAt: string;
    resolvedAt: string | null;
    severity?: string;
    targetKind?: string | null;
    targetId?: string | null;
    targetPath?: string | null;
    fallbackMessage?: string | null;
  }>;
  notificationPreferences: Array<{
    type: string;
    channel: string;
    isEnabled: boolean;
    threshold: number | null;
  }>;
  reportSchedules: Array<{
    id: string;
    reportType: string;
    cadence: string;
    format: string;
    recipients: string[];
    nextRunAt: string;
    isActive: boolean;
    isEnabled?: boolean;
    version?: number;
    timeZoneId?: string;
  }>;
  exportJobs: Record<
    string,
    { status: "Pending" | "Ready" | "Failed"; attempts: number }
  >;
  staffUsers: Array<{
    id: string;
    email: string | null;
    name: string | null;
    roleId: string | null;
    locationScope: string | null;
    status: string;
    isOwner: boolean;
    roleName?: string;
    capabilities?: string[];
    allowedActions?: string[];
  }>;
  roles: Array<{
    id: string;
    name: string;
    permissions: string;
    maxDiscountPercent: number | null;
    maxUnauthorizedRefundAmount: number | null;
  }>;
  auditLog: Array<{
    id: string;
    actor: string;
    action: string;
    target: string | null;
    reason: string | null;
    occurredAt: string;
  }>;
  inviteTokens: Record<string, string>;
}

const state: ScenarioState = {
  checklist: {},
  locations: [],
  registers: [],
  shifts: [],
  shiftCashMovements: [],
  products: [],
  qtyOnHand: 0,
  qtyInTransit: 0,
  stockVersion: "1",
  sales: [],
  afterSaleOperations: {},
  held: [],
  favouritesJson: "{}",
  movements: [],
  transfers: [],
  v2Transfers: [],
  v2Receipts: {},
  v2Counts: [],
  counts: [],
  pendingAdjustmentId: null,
  suppliers: [
    {
      id: "44444444-4444-4444-8444-444444444401",
      name: "Tema Wholesale",
      email: "orders@tema.gh",
      phone: "+233200000001",
    },
  ],
  supplierProducts: [],
  purchaseOrders: [],
  goodsReceipts: [],
  notifications: [
    {
      id: "b1111111-1111-4111-8111-111111111111",
      type: "LowStock",
      channel: "InApp",
      title: "Sugar 1kg is below reorder",
      message: "Qty on hand is low.",
      occurrences: 2,
      isRead: false,
      lastRaisedAt: new Date().toISOString(),
      resolvedAt: null,
      severity: "Warning",
      targetKind: null,
      targetId: null,
      targetPath: "https://example.invalid/unsafe",
      fallbackMessage: "This alert's original item is unavailable.",
    },
    {
      id: "b2222222-2222-4222-8222-222222222222",
      type: "StockConflict",
      channel: "InApp",
      title: "Sale conflict",
      message: "Review the sale",
      occurrences: 1,
      isRead: false,
      lastRaisedAt: new Date().toISOString(),
      resolvedAt: null,
      severity: "Critical",
      targetKind: "Sale",
      targetId: SALE_ID,
      targetPath: `/sales/${SALE_ID}`,
      fallbackMessage: null,
    },
  ],
  notificationPreferences: [
    { type: "LowStock", channel: "InApp", isEnabled: true, threshold: 5 },
    { type: "LowStock", channel: "Email", isEnabled: false, threshold: 5 },
    { type: "LowStock", channel: "Push", isEnabled: false, threshold: 5 },
    { type: "Expiry", channel: "InApp", isEnabled: true, threshold: null },
  ],
  reportSchedules: [],
  exportJobs: {},
  staffUsers: [
    {
      id: USER_ID,
      email: "owner@kwame.gh",
      name: "Kwame Owner",
      roleId: "11111111-aaaa-4111-8111-111111111111",
      locationScope: null,
      status: "Active",
      isOwner: true,
      roleName: "Owner",
      capabilities: ["ManageUsers", "ViewReports", "ViewProfit"],
      allowedActions: [],
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      email: "cashier@kwame.gh",
      name: "Ama Mensah",
      roleId: "22222222-aaaa-4222-8222-222222222222",
      locationScope: null,
      status: "Invited",
      isOwner: false,
      roleName: "Cashier",
      capabilities: ["Sell", "Refund"],
      allowedActions: ["revokeInvitation"],
    },
  ],
  roles: [
    {
      id: "11111111-aaaa-4111-8111-111111111111",
      name: "Owner",
      permissions: "ManageUsers,ViewReports,ViewProfit",
      maxDiscountPercent: 100,
      maxUnauthorizedRefundAmount: null,
    },
    {
      id: "22222222-aaaa-4222-8222-222222222222",
      name: "Cashier",
      permissions: "Sell",
      maxDiscountPercent: 5,
      maxUnauthorizedRefundAmount: 50,
    },
  ],
  auditLog: [
    {
      id: "a1111111-1111-4111-8111-111111111111",
      actor: "owner@kwame.gh",
      action: "UserInvited",
      target: "cashier@kwame.gh",
      reason: "Onboarding",
      occurredAt: new Date().toISOString(),
    },
  ],
  inviteTokens: {},
};

function tenant() {
  return {
    id: TENANT_ID,
    name: "Kwame Provisions",
    country: "GH",
    currency: "GHS",
    businessType: "Retail",
    valuationMethod: "WeightedAverage",
    onboardingChecklist: JSON.stringify(state.checklist),
    sampleDataLoaded: false,
    adjustmentApprovalThreshold: 250,
    poApprovalThreshold: 5000,
    tillVarianceThreshold: 20,
    returnAuthorizationThreshold: 100,
    requireExpiryOnBatchReceipt: true,
    billingEmail: "owner@kwame.gh",
    address: "12 Oxford Street, Accra",
    phone: "+233201234567",
  };
}

function sale(qty: number, requestedLines?: { qty: string; productId: string }[]) {
  const lines = (
    requestedLines?.length
      ? requestedLines
      : [{ qty: String(qty), productId: PRODUCT_ID }]
  ).map((requested, index) => {
    const product = state.products.find((item) => item["id"] === requested.productId);
    const lineQty = Number(requested.qty);
    const unitPrice = Number(product?.["sellingPrice"] ?? 10);
    const subtotal = unitPrice * lineQty;
    const taxTotal = Number((subtotal * 0.15).toFixed(2));
    return {
      id: index === 0 ? "d9999999-9999-4999-8999-999999999999" : crypto.randomUUID(),
      productId: requested.productId,
      variantId: null,
      batchId: null,
      productName:
        typeof product?.["name"] === "string" ? product["name"] : "Sugar 1kg",
      qty: lineQty,
      qtyReturned: 0,
      qtyReturnable: lineQty,
      unitPrice,
      lineDiscount: 0,
      taxAmount: taxTotal,
      lineTotal: subtotal + taxTotal,
      taxComponents: JSON.stringify([{ name: "VAT", amount: taxTotal }]),
      note: null,
      allowedActions: ["return", "exchange", "void"],
      blockerCodes: [],
    };
  });
  const subtotal = lines.reduce((total, item) => total + item.unitPrice * item.qty, 0);
  const taxTotal = lines.reduce((total, item) => total + item.taxAmount, 0);
  return {
    id: SALE_ID,
    clientSaleId: "b9999999-9999-4999-8999-999999999999",
    locationId: LOCATION_ID,
    registerId: REGISTER_ID,
    shiftId: SHIFT_ID,
    cashierId: "owner@kwame.gh",
    status: "Completed",
    version: "sale-version-1",
    subtotal,
    discountTotal: 0,
    taxTotal,
    grandTotal: subtotal + taxTotal,
    changeDue: 2,
    stockConflictFlag: false,
    occurredAt: new Date().toISOString(),
    lines,
    payments: [{ tender: "Cash", amount: 25, reference: null }],
  };
}

export function resetUs1Scenario(): void {
  mockLoginRole = "Owner";
  state.checklist = {};
  state.locations = [];
  state.registers = [];
  state.shifts = [];
  state.shiftCashMovements = [];
  state.products = [];
  state.qtyOnHand = 0;
  state.qtyInTransit = 0;
  state.stockVersion = "1";
  state.sales = [];
  state.afterSaleOperations = {};
  state.held = [];
  state.favouritesJson = "{}";
  state.movements = [];
  state.transfers = [];
  state.v2Transfers = [];
  state.v2Receipts = {};
  state.v2Counts = [];
  state.counts = [];
  state.pendingAdjustmentId = null;
}

function v2TransferSummary(transfer: Record<string, unknown>): Record<string, unknown> {
  const lines = transfer["lines"] as Array<Record<string, unknown>>;
  return {
    id: transfer["id"],
    fromLocationId: transfer["fromLocationId"],
    toLocationId: transfer["toLocationId"],
    status: transfer["status"],
    protocolVersion: transfer["protocolVersion"],
    version: transfer["version"],
    finalShortage: transfer["finalShortage"],
    createdAt: transfer["createdAt"],
    lineCount: lines.length,
    totalDispatched: lines.reduce(
      (sum, line) => sum + Number(line["quantityDispatched"]),
      0,
    ),
    totalReceived: lines.reduce(
      (sum, line) => sum + Number(line["cumulativeQuantityReceived"]),
      0,
    ),
    totalOutstanding: lines.reduce(
      (sum, line) => sum + Number(line["outstandingQuantity"]),
      0,
    ),
  };
}

function etaggedTransfer(transfer: Record<string, unknown>, status = 200) {
  return HttpResponse.json(transfer, {
    status,
    headers: { ETag: `"${String(transfer["version"])}"` },
  });
}

function countSummary(count: Record<string, unknown>): Record<string, unknown> {
  return {
    id: count["id"],
    locationId: count["locationId"],
    scope: count["scope"],
    status: count["status"],
    openedAt: count["openedAt"],
    totalLines: count["totalLines"],
    countedLines: count["countedLines"],
    version: count["version"],
  };
}

function etaggedCount(count: Record<string, unknown>, status = 200) {
  return HttpResponse.json(count, {
    status,
    headers: { ETag: `"${String(count["version"])}"` },
  });
}

const US8_TEST_STATE_KEY = "__inventoryms_us8_test_state";
function persistUs8TestState() {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(
    US8_TEST_STATE_KEY,
    JSON.stringify({
      locations: state.locations,
      products: state.products,
      qtyOnHand: state.qtyOnHand,
      qtyInTransit: state.qtyInTransit,
      stockVersion: state.stockVersion,
      v2Counts: state.v2Counts,
      v2Transfers: state.v2Transfers,
      v2Receipts: state.v2Receipts,
    }),
  );
}

function restoreUs8TestState() {
  if (typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(US8_TEST_STATE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Partial<ScenarioState>;
    if (saved.locations) state.locations = saved.locations;
    if (saved.products) state.products = saved.products;
    if (typeof saved.qtyOnHand === "number") state.qtyOnHand = saved.qtyOnHand;
    if (typeof saved.qtyInTransit === "number") state.qtyInTransit = saved.qtyInTransit;
    if (typeof saved.stockVersion === "string") state.stockVersion = saved.stockVersion;
    if (saved.v2Counts) state.v2Counts = saved.v2Counts;
    if (saved.v2Transfers) state.v2Transfers = saved.v2Transfers;
    if (saved.v2Receipts) state.v2Receipts = saved.v2Receipts;
  } catch {
    localStorage.removeItem(US8_TEST_STATE_KEY);
  }
}

export const us1ScenarioHandlers = [
  http.post("*/__test__/ux/seed-large-catalog", () => {
    uxLargeCatalogEnabled = true;
    return HttpResponse.json({ seeded: true, totalCount: 100_000, pageSize: 50 });
  }),
  http.post("*/__test__/ux/reset-large-catalog", () => {
    uxLargeCatalogEnabled = false;
    return HttpResponse.json({ reset: true });
  }),
  http.post("*/__test__/us8/seed-large-count", () => {
    const id = "88888888-8888-4888-8888-888888888888";
    const count: Record<string, unknown> = {
      id,
      locationId: LOCATION_ID,
      scope: "Full",
      status: "Open",
      openedAt: new Date().toISOString(),
      submittedAt: null,
      approvedAt: null,
      reviewerReason: null,
      totalLines: 100_000,
      countedLines: 0,
      uncountedExamples: [
        {
          lineId: "00000000-0000-4000-8000-000000000001",
          productId: PRODUCT_ID,
          productName: "Stress product 1",
          sku: "STRESS-1",
        },
      ],
      version: "1",
      lines: [],
      largeCount: true,
    };
    state.v2Counts = [
      count,
      ...state.v2Counts.filter((existing) => existing["id"] !== id),
    ];
    persistUs8TestState();
    return HttpResponse.json({ seeded: true, id });
  }),
  http.post("*/__test__/us8/seed", () => {
    uxLargeCatalogEnabled = false;
    state.locations = [
      {
        id: LOCATION_ID,
        name: "Main Shop",
        address: "Accra",
        kind: "Shop",
        isActive: true,
      },
      {
        id: LOCATION_B_ID,
        name: "Warehouse",
        address: "Tema",
        kind: "Warehouse",
        isActive: true,
      },
    ];
    state.products = [
      {
        id: PRODUCT_ID,
        name: "Sugar 1kg",
        description: null,
        sku: "SUG-001",
        barcode: "1234567890123",
        categoryId: CATEGORY_ID,
        unitOfMeasure: "Each",
        allowFractional: false,
        sellingPrice: 8,
        costPrice: 6,
        taxTreatmentCode: "GH-STD",
        trackingMode: "Simple",
        status: "Active",
        reorderPoint: 5,
        reorderQuantity: 20,
        leadTimeDays: 3,
        variantAttributes: [],
        variants: [],
      },
      {
        id: "77777777-7777-4777-8777-777777777777",
        name: "Rice 5kg",
        description: null,
        sku: "RIC-005",
        barcode: "1234567890124",
        categoryId: CATEGORY_ID,
        unitOfMeasure: "Each",
        allowFractional: false,
        sellingPrice: 45,
        costPrice: 35,
        taxTreatmentCode: "GH-STD",
        trackingMode: "Simple",
        status: "Active",
        reorderPoint: 3,
        reorderQuantity: 10,
        leadTimeDays: 3,
        variantAttributes: [],
        variants: [],
      },
    ];
    state.qtyOnHand = 10;
    state.qtyInTransit = 0;
    state.stockVersion = "1";
    persistUs8TestState();
    return HttpResponse.json({ seeded: true });
  }),
  http.post("*/__test__/us8/bump-stock-version", () => {
    restoreUs8TestState();
    state.stockVersion = String(Number(state.stockVersion) + 1);
    persistUs8TestState();
    return HttpResponse.json({ version: state.stockVersion });
  }),
  http.post("*/api/v1/auth/register", () =>
    HttpResponse.json(
      {
        tenantId: TENANT_ID,
        businessName: "Kwame Provisions",
        subscriptionStatus: "Trialing",
        accessToken: accessToken(),
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        refreshToken: "refresh-token",
      },
      { status: 201 },
    ),
  ),
  http.post("*/api/v1/auth/login", async ({ request }) => {
    const body = (await request.json()) as { email?: string };
    mockLoginRole = body.email?.startsWith("staff@") ? "Staff" : "Owner";
    return HttpResponse.json({
      requiresTwoFactor: false,
      accessToken: accessToken(mockLoginRole),
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      refreshToken: "refresh-token",
    });
  }),
  http.post("*/api/v1/auth/refresh", () =>
    HttpResponse.json({
      accessToken: accessToken(mockLoginRole),
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      refreshToken: "refresh-token",
    }),
  ),
  http.post("*/api/v1/auth/pin/exchange", async ({ request }) => {
    const body = (await request.json()) as {
      userId?: string;
      pin?: string;
      registerId?: string;
    };
    if (!body.userId || !body.pin || !body.registerId) {
      return HttpResponse.json(
        { title: "Invalid request", status: 400 },
        { status: 400 },
      );
    }
    return HttpResponse.json({
      accessToken: accessToken(),
      tokenType: "Bearer",
    });
  }),

  http.get("*/api/v1/tenant", () => HttpResponse.json(tenant())),
  http.get("*/api/v1/tenant/access-context", () =>
    HttpResponse.json({
      userId: USER_ID,
      tenantId: TENANT_ID,
      role: mockLoginRole,
      permissions:
        mockLoginRole === "Owner"
          ? [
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
            ]
          : ["Sell"],
      allowedLocationIds: [LOCATION_ID],
      permissionRevision: `ux-mock-${mockLoginRole}-permissions-v1`,
      entitlementRevision: "ux-mock-entitlements-v1",
      effectiveFeatures: {
        purchaseOrders: true,
        batchExpiry: true,
        serials: false,
        multiCurrency: false,
        customRoles: false,
        advancedReports: true,
        integrations: false,
      },
      requiredPlanLabels: {
        serials: "Enterprise",
        multiCurrency: "Enterprise",
        customRoles: "Enterprise",
        integrations: "Enterprise",
      },
      accessMode: "normal",
      operationalDeadlineUtc: null,
    }),
  ),
  http.patch("*/api/v1/tenant", async ({ request }) => {
    const body = (await request.json()) as { onboardingChecklist?: string };
    if (body.onboardingChecklist) {
      state.checklist = JSON.parse(body.onboardingChecklist) as Record<string, boolean>;
    }
    return HttpResponse.json(tenant());
  }),
  http.get("*/api/v1/subscription", () =>
    HttpResponse.json({
      plan: "Professional",
      status: "Trialing",
      trialEndsAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      locationLimit: 3,
      userLimit: 10,
      productLimit: 5000,
      locationCount: state.locations.length,
      userCount: 1,
      productCount: state.products.length,
    }),
  ),

  http.get("*/api/v2/billing/plans", () =>
    HttpResponse.json([
      {
        id: "aaaaaaaa-0000-4000-8000-000000000001",
        name: "Free",
        tier: "Free",
        monthlyPrice: 0,
        annualPrice: 0,
        currency: "GHS",
        contactSales: false,
      },
      {
        id: "aaaaaaaa-0000-4000-8000-000000000002",
        name: "Standard",
        tier: "Standard",
        monthlyPrice: 249,
        annualPrice: 2390,
        currency: "GHS",
        annualSavings: 598,
        contactSales: false,
      },
      {
        id: "aaaaaaaa-0000-4000-8000-000000000003",
        name: "Professional",
        tier: "Professional",
        monthlyPrice: 499,
        annualPrice: 4790,
        currency: "GHS",
        annualSavings: 1198,
        contactSales: false,
      },
    ]),
  ),
  http.get("*/api/v2/billing/subscription", ({ request }) => {
    const billingState = request.headers.get("x-e2e-billing-state");
    return HttpResponse.json({
      id: "11111111-1111-4111-8111-111111111111",
      plan:
        billingState === "trial"
          ? "Professional"
          : billingState === "grace" || billingState === "readonly"
            ? "Standard"
            : "Free",
      status:
        billingState === "trial"
          ? "Trialing"
          : billingState === "grace"
            ? "PastDue"
            : billingState === "readonly"
              ? "ReadOnly"
              : "Active",
      billingCycle: "Monthly",
      currentPeriodStart: "2026-11-01T00:00:00Z",
      currentPeriodEnd: "2026-12-01T00:00:00Z",
      trialEndsAt: null,
      graceExpiresAt:
        billingState === "grace"
          ? "2026-12-08T00:00:00Z"
          : billingState === "readonly"
            ? "2026-12-08T00:00:00Z"
            : null,
      canPerformPaidMutations: billingState !== "readonly",
      outstandingAmount:
        billingState === "grace" || billingState === "readonly" ? 249 : null,
      retryStatus: billingState === "grace" ? "retrying" : null,
      usage: [],
    });
  }),
  http.post("*/api/v2/billing/plan-change-previews", async ({ request }) => {
    const body = (await request.json()) as {
      targetPlanId: string;
      billingCycle: number;
    };
    const billingState = request.headers.get("x-e2e-billing-state");
    const plans = [
      {
        id: "aaaaaaaa-0000-4000-8000-000000000001",
        name: "Free",
        tier: "Free",
        monthlyPrice: 0,
        annualPrice: 0,
      },
      {
        id: "aaaaaaaa-0000-4000-8000-000000000002",
        name: "Standard",
        tier: "Standard",
        monthlyPrice: 249,
        annualPrice: 2390,
      },
      {
        id: "aaaaaaaa-0000-4000-8000-000000000003",
        name: "Professional",
        tier: "Professional",
        monthlyPrice: 499,
        annualPrice: 4790,
      },
    ];
    const currentName =
      billingState === "trial"
        ? "Professional"
        : billingState === "grace" || billingState === "readonly"
          ? "Standard"
          : "Free";
    const current = plans.find((plan) => plan.name === currentName);
    const target = plans.find((plan) => plan.id === body.targetPlanId);
    if (!current || !target) {
      return HttpResponse.json(
        { message: "The requested plan change is unavailable." },
        { status: 404 },
      );
    }
    const annual = body.billingCycle === 1;
    const currentAmount = current.monthlyPrice;
    const targetAmount = annual ? target.annualPrice : target.monthlyPrice;
    const now = new Date();
    const nextRenewal = new Date(now.getTime() + 30 * 86_400_000).toISOString();
    const terms = (plan: (typeof plans)[number], cycle: "Monthly" | "Annual") => ({
      planId: plan.id,
      planName: plan.name,
      tier: plan.tier,
      billingCycle: cycle,
      publishedAmount: cycle === "Annual" ? plan.annualPrice : plan.monthlyPrice,
      currency: "GHS",
      features: {},
    });
    if (current.name === target.name && !annual) {
      return HttpResponse.json({
        selectionStatus: "no_change",
        resolvedPurpose: null,
        currentTerms: terms(current, "Monthly"),
        targetTerms: terms(target, "Monthly"),
        quoteId: null,
        expiresAt: null,
        baseAmount: null,
        taxAmount: null,
        prorationCredit: null,
        totalAmount: null,
        effectiveAt: null,
        nextRenewalAt: null,
        nextRenewalTotal: null,
        exceededLimits: null,
        requiresAcknowledgement: null,
        commitAction: null,
        commitOperation: null,
        reasonCode: null,
        alternatives: null,
        contactAction: null,
      });
    }
    return HttpResponse.json({
      selectionStatus: "reviewable",
      resolvedPurpose: current.name === "Free" ? "NewSubscription" : "Upgrade",
      currentTerms: terms(current, "Monthly"),
      targetTerms: terms(target, annual ? "Annual" : "Monthly"),
      quoteId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
      baseAmount: targetAmount,
      taxAmount: 0,
      prorationCredit: 0,
      totalAmount: targetAmount,
      effectiveAt: now.toISOString(),
      nextRenewalAt: nextRenewal,
      nextRenewalTotal: targetAmount,
      exceededLimits: [],
      requiresAcknowledgement: false,
      commitAction: targetAmount >= currentAmount ? "pay" : "schedule",
      commitOperation:
        targetAmount >= currentAmount ? "create_payment_intent" : "schedule_change",
      reasonCode: null,
      alternatives: null,
      contactAction: null,
    });
  }),
  http.get("*/api/v2/billing/payment-methods", () =>
    HttpResponse.json([
      {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        kind: "card",
        status: "Active",
        provider: "paystack",
        maskedIdentifier: "**** 4242",
        brand: "Visa",
        expiryMonth: 12,
        expiryYear: 2028,
        renewalMode: "Automatic",
      },
    ]),
  ),
  http.get("*/api/v2/billing/payment-methods/quote", () =>
    HttpResponse.json({ baseAmount: 1, taxAmount: 0, totalAmount: 1, currency: "GHS" }),
  ),
  http.post("*/api/v2/billing/payment-methods", () =>
    HttpResponse.json(
      {
        intentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        pendingMethodId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        reference: "replacement-ref",
        status: "awaiting_approval",
        amount: 1,
        currency: "GHS",
        authorizationUrl: null,
        approvalMessage: "Approve the verification charge",
        pollAfterSeconds: 5,
      },
      { status: 202 },
    ),
  ),
  http.get("*/api/v2/billing/invoices", () =>
    HttpResponse.json({
      items: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          number: "BILL-RENEWAL-1",
          status: "Paid",
          amount: 30,
          taxAmount: 0,
          currency: "GHS",
          createdAt: "2026-11-26T00:00:00Z",
        },
      ],
      page: 1,
      pageSize: 50,
      totalCount: 1,
    }),
  ),
  http.get(
    "*/api/v2/billing/invoices/:id/pdf",
    () =>
      new HttpResponse("%PDF-1.4\n%%EOF", {
        headers: { "Content-Type": "application/pdf" },
      }),
  ),
  http.patch("*/api/v2/billing/contact", () => new HttpResponse(null, { status: 204 })),
  http.post("*/api/v2/billing/quotes", async ({ request }) => {
    const body = (await request.json()) as { billingCycle?: number };
    const amount = body.billingCycle === 1 ? 2390 : 249;
    return HttpResponse.json({
      quoteId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      currency: "GHS",
      baseAmount: amount,
      taxAmount: 0,
      totalAmount: amount,
      prorationCredit: 0,
      effectiveAt: new Date().toISOString(),
      nextRenewalAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      nextRenewalTotal: amount,
      exceededLimits: [],
      requiresAcknowledgement: false,
    });
  }),
  http.post("*/api/v2/billing/payment-intents", async ({ request }) => {
    const body = (await request.json()) as { methodKind?: string };
    const card = body.methodKind === "card";
    return HttpResponse.json(
      {
        intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        status: card ? "pending" : "awaiting_approval",
        authorizationUrl: card ? "https://checkout.paystack.com/mock-checkout" : null,
        approvalMessage: card ? null : "Approve the payment on your phone",
        pollAfterSeconds: 5,
      },
      { status: card ? 201 : 202 },
    );
  }),
  http.get("*/api/v2/billing/payment-intents/:id", () =>
    HttpResponse.json({
      intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      status: "pending",
      pollAfterSeconds: 5,
    }),
  ),
  http.get("*/api/v2/billing/payment-intents", () => HttpResponse.json([])),
  http.post("*/api/v2/billing/subscription/upgrade", () =>
    HttpResponse.json({
      id: "11111111-1111-4111-8111-111111111111",
      plan: "Professional",
      status: "Active",
      billingCycle: "Monthly",
      currentPeriodStart: "2026-11-01T00:00:00Z",
      currentPeriodEnd: "2026-12-01T00:00:00Z",
      trialEndsAt: null,
      usage: [],
      canPerformPaidMutations: true,
    }),
  ),
  http.post("*/api/v2/billing/subscription/downgrade", () =>
    HttpResponse.json({
      id: "11111111-1111-4111-8111-111111111111",
      plan: "Standard",
      status: "Active",
      billingCycle: "Monthly",
      currentPeriodStart: "2026-11-01T00:00:00Z",
      currentPeriodEnd: "2026-12-01T00:00:00Z",
      trialEndsAt: null,
      usage: [],
      canPerformPaidMutations: true,
    }),
  ),
  http.post("*/api/v2/billing/changes", () =>
    HttpResponse.json({
      id: "11111111-1111-4111-8111-111111111111",
      plan: "Standard",
      status: "Active",
      billingCycle: "Monthly",
      currentPeriodStart: "2026-11-01T00:00:00Z",
      currentPeriodEnd: "2026-12-01T00:00:00Z",
      trialEndsAt: null,
      usage: [],
      scheduledChangeId: "12121212-1212-4121-8121-121212121212",
      scheduledChangeKind: "Downgrade",
      scheduledChangeEffectiveAt: "2026-12-01T00:00:00Z",
      canPerformPaidMutations: true,
    }),
  ),
  http.delete(
    "*/api/v2/billing/changes/:id",
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.post("*/api/v2/billing/cancellation", () =>
    HttpResponse.json({
      id: "11111111-1111-4111-8111-111111111111",
      plan: "Standard",
      status: "Active",
      billingCycle: "Monthly",
      currentPeriodStart: "2026-11-01T00:00:00Z",
      currentPeriodEnd: "2026-12-01T00:00:00Z",
      trialEndsAt: null,
      cancelledAt: "2026-12-01T00:00:00Z",
      purgeAt: "2027-03-01T00:00:00Z",
      usage: [],
      canPerformPaidMutations: true,
    }),
  ),
  http.post("*/api/v2/billing/subscription/cancel", () =>
    HttpResponse.json({
      id: "11111111-1111-4111-8111-111111111111",
      plan: "Standard",
      status: "Active",
      billingCycle: "Monthly",
      currentPeriodStart: "2026-11-01T00:00:00Z",
      currentPeriodEnd: "2026-12-01T00:00:00Z",
      trialEndsAt: null,
      cancelledAt: "2026-12-01T00:00:00Z",
      purgeAt: "2027-03-01T00:00:00Z",
      usage: [],
      canPerformPaidMutations: true,
    }),
  ),
  http.delete(
    "*/api/v2/billing/cancellation",
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.post("*/api/v2/billing/recovery", () =>
    HttpResponse.json(
      {
        intentId: "abababab-abab-4aba-8aba-abababababab",
        status: "awaiting_approval",
        authorizationUrl: null,
        approvalMessage: "Approve recovery on your phone",
        pollAfterSeconds: 5,
      },
      { status: 202 },
    ),
  ),

  http.get("*/api/v1/locations", () => {
    restoreUs8TestState();
    return HttpResponse.json(state.locations);
  }),
  http.post("*/api/v1/locations", async ({ request }) => {
    const body = (await request.json()) as {
      name: string;
      address?: string;
      kind: string;
    };
    const record = {
      id: state.locations.length === 0 ? LOCATION_ID : LOCATION_B_ID,
      name: body.name,
      address: body.address ?? "",
      kind: body.kind,
      isActive: true,
    };
    state.locations = [...state.locations, record];
    return HttpResponse.json(record, { status: 201 });
  }),

  http.get("*/api/v1/categories", () =>
    HttpResponse.json([
      { id: CATEGORY_ID, name: "Groceries", parentId: null, children: [] },
    ]),
  ),
  http.get("*/api/v1/tax-treatments", () =>
    HttpResponse.json([
      {
        id: "66666666-6666-4666-8666-666666666666",
        code: "GH-STD",
        name: "Ghana standard",
        countryCode: "GH",
        componentsJson: '[{"name":"VAT","rate":0.15}]',
      },
    ]),
  ),

  http.get("*/api/v1/products", ({ request }) => {
    restoreUs8TestState();
    const url = new URL(request.url);
    const search = url.searchParams.get("search")?.toLowerCase() ?? "";
    if (uxLargeCatalogEnabled) {
      const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
      const pageSize = Math.max(
        1,
        Math.min(200, Number(url.searchParams.get("pageSize") ?? 50)),
      );
      const match = /^stress-(\d{1,6})$/.exec(search);
      if (match) {
        const index = Number(match[1]) - 1;
        const items =
          index >= 0 && index < 100_000 ? [stressCatalogProduct(index)] : [];
        return HttpResponse.json({
          items,
          page: 1,
          pageSize,
          totalCount: items.length,
        });
      }
      const start = (page - 1) * pageSize;
      const items = Array.from(
        { length: Math.min(pageSize, Math.max(0, 100_000 - start)) },
        (_, offset) => stressCatalogProduct(start + offset),
      );
      return HttpResponse.json({ items, page, pageSize, totalCount: 100_000 });
    }
    const items = state.products.filter((product) => {
      if (search === "") return true;
      const hay =
        `${String(product["name"])} ${String(product["sku"])} ${String(product["barcode"])}`.toLowerCase();
      if (hay.includes(search)) return true;
      return search === "sugr" && hay.includes("sugar");
    });
    return HttpResponse.json({
      items,
      page: 1,
      pageSize: 50,
      totalCount: items.length,
    });
  }),
  http.get("*/api/v1/products/:id", ({ params }) => {
    const product = state.products.find((item) => item["id"] === params["id"]);
    if (!product) {
      return HttpResponse.json(
        { title: "Product not found", status: 404 },
        { status: 404, headers: { "Content-Type": "application/problem+json" } },
      );
    }
    return HttpResponse.json(product, { headers: { ETag: '"product-v1"' } });
  }),
  http.get("*/api/v1/products/barcode/:barcode", ({ params }) => {
    const match = state.products.find(
      (product) => product["barcode"] === params["barcode"],
    );
    if (!match) {
      return HttpResponse.json(
        { title: "No product matches this barcode.", status: 404 },
        { status: 404, headers: { "Content-Type": "application/problem+json" } },
      );
    }
    return HttpResponse.json(match);
  }),
  http.post("*/api/v1/products", async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    const ids = [PRODUCT_ID, RICE_ID, OIL_ID];
    const record = {
      id: ids[state.products.length] ?? crypto.randomUUID(),
      name: body["name"],
      description: null,
      sku: body["sku"],
      barcode: body["barcode"] ?? null,
      categoryId: body["categoryId"] ?? null,
      unitOfMeasure: "Each",
      allowFractional: false,
      sellingPrice: Number(body["sellingPrice"]),
      costPrice: Number(body["costPrice"]),
      taxTreatmentCode: body["taxTreatmentCode"] ?? null,
      trackingMode: body["trackingMode"] ?? "Simple",
      status: "Active",
      reorderPoint: null,
      reorderQuantity: null,
      leadTimeDays: null,
      variantAttributes: [],
      variants: [],
    };
    state.products = [...state.products, record];
    return HttpResponse.json(record, { status: 201 });
  }),

  http.get("*/api/v1/stock", ({ request }) => {
    const url = new URL(request.url);
    const groupBy = url.searchParams.get("groupBy");
    const items =
      groupBy === "product"
        ? [
            {
              productId: PRODUCT_ID,
              productName: "Sugar 1kg",
              variantId: null,
              locationId: null,
              batchId: null,
              qtyOnHand: state.qtyOnHand,
              qtyInTransit: state.qtyInTransit,
              qtyQuarantine: 0,
              avgUnitCost: null,
            },
          ]
        : state.products.map((product) => ({
            productId: product["id"],
            productName: product["name"],
            variantId: null,
            locationId: LOCATION_ID,
            batchId: null,
            qtyOnHand: state.qtyOnHand,
            qtyInTransit: state.qtyInTransit,
            qtyQuarantine: 0,
            avgUnitCost: 6,
          }));
    return HttpResponse.json({
      items,
      page: 1,
      pageSize: 50,
      totalCount: items.length,
    });
  }),
  http.post("*/api/v1/stock/adjustments", async ({ request }) => {
    const body = (await request.json()) as {
      lines: { qtyDelta: string; productId: string }[];
      reasonCode?: string;
      note?: string;
    };
    const delta = body.lines.reduce((total, line) => total + Number(line.qtyDelta), 0);
    if (Math.abs(delta) >= 50) {
      state.pendingAdjustmentId = "a1111111-1111-4111-8111-111111111111";
      return HttpResponse.json({
        status: "PendingApproval",
        movementProductIds: [],
        adjustmentId: state.pendingAdjustmentId,
      });
    }
    state.qtyOnHand += delta;
    state.movements = [
      ...state.movements,
      {
        id: crypto.randomUUID(),
        type: "Adjustment",
        productId: body.lines[0]?.productId ?? PRODUCT_ID,
        variantId: null,
        batchId: null,
        locationId: LOCATION_ID,
        qtyDelta: delta,
        reasonCode: body.reasonCode ?? "Correction",
        note: body.note ?? null,
        userId: "owner@kwame.gh",
        occurredAt: new Date().toISOString(),
        correlationId: null,
      },
    ];
    return HttpResponse.json({
      status: "Applied",
      movementProductIds: [PRODUCT_ID],
      adjustmentId: null,
    });
  }),

  http.get("*/api/v1/registers", () =>
    HttpResponse.json(state.registers, {
      headers: { ETag: '"registers-list"' },
    }),
  ),
  http.get("*/api/v1/shifts", () =>
    HttpResponse.json(state.shifts.filter((shift) => shift["status"] === "Open")),
  ),
  http.get("*/api/v1/registers/:registerId/shifts", ({ params }) =>
    HttpResponse.json(
      state.shifts.filter((shift) => shift["registerId"] === params["registerId"]),
    ),
  ),
  http.post("*/api/v1/registers", async ({ request }) => {
    const body = (await request.json()) as { name: string; locationId: string };
    const record = {
      id: state.registers.length === 0 ? REGISTER_ID : crypto.randomUUID(),
      locationId: body.locationId,
      name: body.name,
      isActive: true,
    };
    state.registers = [...state.registers, record];
    return HttpResponse.json(record, { status: 201 });
  }),
  http.patch("*/api/v1/registers/:id", async ({ params, request }) => {
    const body = (await request.json()) as {
      name?: string | null;
      isActive?: boolean | null;
    };
    const ifMatch = request.headers.get("If-Match");
    if (ifMatch && ifMatch !== '"registers-list"' && ifMatch !== '"register-updated"') {
      return HttpResponse.json(
        { title: "Conflict", status: 409, detail: "Register was updated elsewhere." },
        { status: 409 },
      );
    }
    const index = state.registers.findIndex((register) => register.id === params.id);
    if (index === -1) {
      return HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
    }
    const current = state.registers[index];
    if (!current) {
      return HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
    }
    const updated = {
      ...current,
      ...(body.name != null ? { name: body.name } : {}),
      ...(body.isActive != null ? { isActive: body.isActive } : {}),
    };
    state.registers = state.registers.map((register) =>
      register.id === params.id ? updated : register,
    );
    return HttpResponse.json(updated, { headers: { ETag: '"register-updated"' } });
  }),
  http.get("*/api/v1/sync/snapshot", ({ request }) => {
    const registerId =
      new URL(request.url).searchParams.get("registerId") ?? REGISTER_ID;
    return HttpResponse.json({
      watermark: "live-smoke=",
      registerId,
      locationId: LOCATION_ID,
      bundleVersion: "2026.08.gap.1",
      products: [
        {
          id: PRODUCT_ID,
          name: "Sugar 1kg",
          sellingPrice: 12.5,
          allowFractional: false,
          trackingMode: "Simple",
          version: "1",
        },
      ],
      taxTreatments: [],
      stock: [
        {
          productId: PRODUCT_ID,
          qtyOnHand: 10,
          qtyInTransit: 0,
          qtyQuarantine: 0,
          version: "1",
        },
      ],
      favourites: null,
      receiptTemplate: null,
      deleted: [],
    });
  }),
  http.post("*/api/v1/registers/:registerId/shifts", async ({ params, request }) => {
    const body = (await request.json()) as { openingFloat: string };
    const shift = {
      id: SHIFT_ID,
      registerId: String(params["registerId"]),
      openedBy: "owner@kwame.gh",
      openedAt: new Date().toISOString(),
      openingFloat: Number(body.openingFloat),
      status: "Open",
    };
    state.shifts = [
      ...state.shifts.filter((item) => item["registerId"] !== params["registerId"]),
      shift,
    ];
    return HttpResponse.json(shift, { status: 201 });
  }),
  http.get("*/api/v1/shifts/:shiftId/z-report", ({ params }) => {
    const shift = state.shifts.find((item) => item["id"] === params["shiftId"]);
    if (!shift)
      return HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
    const shiftMovements = state.shiftCashMovements.filter(
      (item) => item["shiftId"] === params["shiftId"],
    );
    const expectedCash =
      Number(shift["openingFloat"] ?? 0) +
      shiftMovements.reduce(
        (total, item) =>
          total +
          (item["type"] === "CashIn"
            ? Number(item["amount"] ?? 0)
            : -Number(item["amount"] ?? 0)),
        0,
      );
    const countedCash =
      shift["closingCounted"] == null ? null : Number(shift["closingCounted"]);
    return HttpResponse.json({
      shiftId: params["shiftId"],
      sales: 0,
      cashTendered: 0,
      refunds: 0,
      discounts: 0,
      voids: 0,
      expectedCash,
      countedCash,
      variance: countedCash == null ? null : countedCash - expectedCash,
    });
  }),
  http.post("*/api/v1/shifts/:shiftId/cash-movements", async ({ params, request }) => {
    const body = (await request.json()) as {
      type: string;
      amount: number;
      reason: string;
    };
    const movement = {
      id: crypto.randomUUID(),
      shiftId: String(params["shiftId"]),
      ...body,
    };
    state.shiftCashMovements = [...state.shiftCashMovements, movement];
    return HttpResponse.json(movement, { status: 201 });
  }),
  http.post("*/api/v1/shifts/:shiftId/close", async ({ params, request }) => {
    const body = (await request.json()) as { closingCounted: number | null };
    const shift = state.shifts.find((item) => item["id"] === params["shiftId"]);
    if (!shift)
      return HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
    shift["status"] = "Closed";
    shift["closingCounted"] = body.closingCounted;
    return HttpResponse.json(shift);
  }),

  http.post("*/api/v1/sales", async ({ request }) => {
    const body = (await request.json()) as {
      status?: string;
      lines: { qty: string; productId: string }[];
      payments?: { tender: string; amount: string; reference?: string }[];
      clientSaleId?: string;
    };
    const qty = body.lines.reduce((total, line) => total + Number(line.qty), 0);
    if (body.status === "Held") {
      const held = {
        ...sale(qty),
        id: crypto.randomUUID(),
        status: "Held",
        payments: [],
      };
      state.held = [...state.held, held];
      return HttpResponse.json(held, { status: 201 });
    }
    state.qtyOnHand -= qty;
    const completed = {
      ...sale(qty, body.lines),
      clientSaleId: body.clientSaleId ?? "b9999999-9999-4999-8999-999999999999",
      payments: body.payments ?? [{ tender: "Cash", amount: 25, reference: null }],
    };
    state.sales = [...state.sales, completed];
    return HttpResponse.json(completed, { status: 201 });
  }),
  http.get("*/api/v1/sales", () =>
    HttpResponse.json({
      items: state.sales,
      page: 1,
      pageSize: 50,
      totalCount: state.sales.length,
    }),
  ),
  http.get("*/api/v1/sales/held", () => HttpResponse.json(state.held)),
  http.get("*/api/v1/sales/lookup", () => HttpResponse.json(state.sales)),
  http.get("*/api/v1/sales/:id", ({ params }) => {
    const saved = state.sales.find((item) => item["id"] === params["id"]);
    const version =
      typeof saved?.["version"] === "string" ? saved["version"] : "sale-version-1";
    return saved
      ? HttpResponse.json(saved, { headers: { ETag: `"${version}"` } })
      : HttpResponse.json({ title: "Sale not found", status: 404 }, { status: 404 });
  }),
  http.get("*/api/v1/sales/:id/receipt", () =>
    HttpResponse.json({
      id: RECEIPT_ID,
      saleId: SALE_ID,
      number: "RCP-000001",
      payloadJson: JSON.stringify({ lines: 1 }),
      createdAt: new Date().toISOString(),
    }),
  ),

  http.get("*/api/v1/tenant/receipt-template", () =>
    HttpResponse.json({
      templateJson: JSON.stringify({
        businessName: "Kwame Provisions",
        taxIdentifier: "GHA-123456789",
        footer: "Thank you for shopping with us",
      }),
    }),
  ),
  http.put("*/api/v1/tenant/receipt-template", async ({ request }) =>
    HttpResponse.json(await request.json()),
  ),

  http.get("*/api/v1/registers/:registerId/favourites", () =>
    HttpResponse.json({
      registerId: REGISTER_ID,
      layoutJson: state.favouritesJson,
    }),
  ),
  http.put("*/api/v1/registers/:registerId/favourites", async ({ request }) => {
    const body = (await request.json()) as { layoutJson: string };
    state.favouritesJson = body.layoutJson;
    return HttpResponse.json({ registerId: REGISTER_ID, layoutJson: body.layoutJson });
  }),
  http.get("*/api/v1/sales/held/:id", ({ params }) => {
    const match = state.held.find((item) => item["id"] === params["id"]);
    return match
      ? HttpResponse.json(match)
      : HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
  }),
  http.post("*/api/v1/sales/:id/complete", async ({ params, request }) => {
    const body = (await request.json()) as {
      payments: { tender: string; amount: string }[];
    };
    const held = state.held.find((item) => item["id"] === params["id"]);
    state.held = state.held.filter((item) => item["id"] !== params["id"]);
    const completed = {
      ...(held ?? sale(1)),
      status: "Completed",
      payments: body.payments,
      changeDue: 1.05,
    };
    state.sales = [...state.sales, completed];
    return HttpResponse.json(completed);
  }),
  http.post("*/api/v2/returns/reviews", async ({ request }) => {
    const body = (await request.json()) as {
      saleId: string;
      action: string;
      lines: { saleLineId: string; quantity: number; disposition: string }[];
    };
    const saved = state.sales.find((item) => item["id"] === body.saleId) as
      ReturnType<typeof sale> | undefined;
    const lines =
      saved?.lines.flatMap((saleLine) => {
        const selection = body.lines.find((item) => item.saleLineId === saleLine.id);
        if (!selection) return [];
        const fraction = selection.quantity / saleLine.qty;
        const lineRefund = Number(
          (
            saleLine.unitPrice * selection.quantity +
            saleLine.taxAmount * fraction
          ).toFixed(2),
        );
        return [
          {
            saleLineId: saleLine.id,
            productId: saleLine.productId,
            variantId: null,
            productName: saleLine.productName,
            quantity: selection.quantity,
            quantityReturnable: saleLine.qtyReturnable,
            originalUnitPrice: saleLine.unitPrice,
            originalTaxAmount: Number((saleLine.taxAmount * fraction).toFixed(2)),
            lineRefund,
            disposition: selection.disposition,
          },
        ];
      }) ?? [];
    const affectedTotal = Number(
      lines.reduce((total, item) => total + item.lineRefund, 0).toFixed(2),
    );
    return HttpResponse.json(
      {
        saleId: body.saleId,
        sourceVersion: saved?.version ?? "sale-version-1",
        action: body.action,
        expiresAtUtc: new Date(Date.now() + 5 * 60_000).toISOString(),
        reviewToken: "mock-protected-review-token",
        reviewDigest: "mock-review-digest",
        refundTotal: affectedTotal,
        affectedTotal,
        replacementTotal: 0,
        balanceDue: 0,
        replacementLines: [],
        approvalRequired: false,
        lines,
      },
      { headers: { ETag: `"${saved?.version ?? "sale-version-1"}"` } },
    );
  }),
  http.post("*/api/v2/returns", async ({ request }) => {
    const idempotencyKey = request.headers.get("Idempotency-Key") ?? "";
    const replay = state.afterSaleOperations[idempotencyKey];
    if (replay) return HttpResponse.json(replay, { status: 201 });
    const body = (await request.json()) as {
      review: {
        saleId: string;
        lines: { saleLineId: string; quantity: number; disposition: string }[];
      };
      reason?: string | null;
    };
    const saved = state.sales.find((item) => item["id"] === body.review.saleId) as
      ReturnType<typeof sale> | undefined;
    if (!saved)
      return HttpResponse.json(
        { title: "Sale not found", status: 404 },
        { status: 404 },
      );
    const returnedLines = body.review.lines.map((selected) => {
      const line = saved.lines.find((item) => item.id === selected.saleLineId);
      if (!line) throw new Error("The reviewed line was not in the saved sale.");
      line.qtyReturned = line.qtyReturned + selected.quantity;
      line.qtyReturnable = Math.max(0, line.qty - line.qtyReturned);
      return {
        id: crypto.randomUUID(),
        saleLineId: line.id,
        productId: line.productId,
        variantId: null,
        qty: selected.quantity,
        originalUnitPrice: line.unitPrice,
        originalTaxAmount: line.taxAmount,
        lineRefund: line.lineTotal,
        disposition: selected.disposition,
      };
    });
    saved.version = `sale-version-${String(Number(saved.version.split("-").at(-1) ?? 1) + 1)}`;
    saved.status = "PartiallyReturned";
    const result = {
      id: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      originalSaleId: body.review.saleId,
      exchangeSaleId: null,
      status: "Completed",
      authorizationRequired: false,
      authorizedBy: null,
      refundTender: "Original",
      refundTotal: returnedLines.reduce((total, item) => total + item.lineRefund, 0),
      occurredAt: new Date().toISOString(),
      reason: body.reason ?? null,
      lines: returnedLines,
    };
    state.afterSaleOperations[idempotencyKey] = result;
    return HttpResponse.json(result, { status: 201 });
  }),
  http.post("*/api/v1/sales/:id/void", () =>
    HttpResponse.json({ ...(state.sales[0] ?? sale(1)), status: "Voided" }),
  ),
  http.post("*/api/v1/sales/:id/receipt/deliver", async ({ request }) => {
    const body = (await request.json()) as { channel: string; destination: string };
    return HttpResponse.json({
      saleId: SALE_ID,
      channel: body.channel,
      destination: body.destination,
      success: body.channel !== "Sms",
      message: body.channel === "Sms" ? "Carrier rejected the message." : "Queued",
    });
  }),
  http.post("*/api/v1/returns", () =>
    HttpResponse.json({
      id: "f1111111-1111-4111-8111-111111111111",
      originalSaleId: SALE_ID,
      exchangeSaleId: null,
      status: "Completed",
      authorizationRequired: false,
      authorizedBy: null,
      refundTender: "Original",
      refundTotal: 11.5,
      occurredAt: new Date().toISOString(),
      reason: null,
      lines: [],
    }),
  ),
  http.post("*/api/v1/returns/exchange", () =>
    HttpResponse.json({
      id: "f2222222-2222-4222-8222-222222222222",
      originalSaleId: SALE_ID,
      exchangeSaleId: "a6666666-6666-4666-8666-666666666666",
      status: "Completed",
      authorizationRequired: false,
      authorizedBy: null,
      refundTender: "Original",
      refundTotal: -8,
      occurredAt: new Date().toISOString(),
      reason: null,
      lines: [],
    }),
  ),

  http.get("*/api/v1/stock/movements", () =>
    HttpResponse.json({
      items: state.movements,
      page: 1,
      pageSize: 50,
      totalCount: state.movements.length,
    }),
  ),
  http.post("*/api/v1/stock/movements/:id/correct", async ({ params, request }) => {
    const body = (await request.json()) as {
      correctedQtyDelta: string;
      reasonCode: string;
      note?: string;
    };
    const original = state.movements.find((item) => item["id"] === params["id"]);
    const correction = {
      id: crypto.randomUUID(),
      type: "Adjustment",
      productId: original?.["productId"] ?? PRODUCT_ID,
      variantId: null,
      batchId: null,
      locationId: LOCATION_ID,
      qtyDelta: Number(body.correctedQtyDelta) - Number(original?.["qtyDelta"] ?? 0),
      reasonCode: body.reasonCode,
      note: body.note ?? null,
      userId: "owner@kwame.gh",
      occurredAt: new Date().toISOString(),
      correlationId: params["id"],
    };
    state.qtyOnHand += correction.qtyDelta;
    state.movements = [...state.movements, correction];
    return HttpResponse.json(correction);
  }),
  http.get("*/api/v1/stock/adjustment-reasons", () =>
    HttpResponse.json([
      {
        id: "11111111-1111-4111-8111-111111111108",
        code: "Correction",
        name: "Stock correction",
        isSystem: true,
      },
      {
        id: "22222222-2222-4222-8222-222222222201",
        code: "Damage",
        name: "Damaged goods",
        isSystem: true,
      },
      {
        id: "22222222-2222-4222-8222-222222222202",
        code: "PersonalUse",
        name: "Personal use",
        isSystem: true,
      },
    ]),
  ),
  http.post("*/api/v1/stock/adjustments/:id/approve", ({ params }) => {
    state.pendingAdjustmentId = null;
    state.qtyOnHand += 50;
    return HttpResponse.json({
      status: "Applied",
      movementProductIds: [PRODUCT_ID],
      adjustmentId: params["id"],
    });
  }),
  http.post("*/api/v1/stock/adjustments/:id/reject", () => {
    state.pendingAdjustmentId = null;
    return HttpResponse.json({
      status: "Rejected",
      movementProductIds: [],
      adjustmentId: null,
    });
  }),
  http.post("*/api/v1/stock/consumption", async ({ request }) => {
    const body = (await request.json()) as { lines: { qtyDelta: string }[] };
    for (const line of body.lines) state.qtyOnHand += Number(line.qtyDelta);
    return HttpResponse.json({
      status: "Applied",
      movementProductIds: [PRODUCT_ID],
      adjustmentId: null,
    });
  }),

  http.get("*/api/v2/stock/version", () => {
    restoreUs8TestState();
    return HttpResponse.json(
      { version: state.stockVersion },
      { headers: { ETag: `"${state.stockVersion}"` } },
    );
  }),
  http.post("*/api/v2/stock/adjustments", async ({ request }) => {
    const body = (await request.json()) as {
      lines: {
        productId: string;
        quantity: string;
        direction: "Increase" | "Decrease";
      }[];
    };
    const delta = body.lines.reduce(
      (total, line) =>
        total + Number(line.quantity) * (line.direction === "Increase" ? 1 : -1),
      0,
    );
    state.qtyOnHand += delta;
    state.stockVersion = String(Number(state.stockVersion) + 1);
    state.movements = [
      ...state.movements,
      ...body.lines.map((line) => ({
        id: crypto.randomUUID(),
        type: "Adjustment",
        productId: line.productId,
        variantId: null,
        batchId: null,
        locationId: LOCATION_ID,
        qtyDelta: Number(line.quantity) * (line.direction === "Increase" ? 1 : -1),
        reasonCode: "Correction",
        note: "Opening stock",
        userId: "owner@kwame.gh",
        occurredAt: new Date().toISOString(),
        correlationId: null,
      })),
    ];
    return HttpResponse.json(
      {
        result: {
          status: "Applied",
          movementProductIds: body.lines.map((line) => line.productId),
          adjustmentId: null,
        },
        stockVersion: state.stockVersion,
      },
      { headers: { ETag: `"${state.stockVersion}"` } },
    );
  }),
  http.get("*/api/v2/counts", () => {
    restoreUs8TestState();
    const items = state.v2Counts.map(countSummary);
    return HttpResponse.json({
      items,
      page: 1,
      pageSize: 50,
      totalCount: items.length,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    });
  }),
  http.post("*/api/v2/counts", async ({ request }) => {
    const body = (await request.json()) as {
      locationId: string;
      scope: string;
      productIds: string[];
    };
    const id = crypto.randomUUID();
    const scopedProducts =
      body.scope === "Spot"
        ? state.products.filter((product) =>
            body.productIds.includes(String(product["id"])),
          )
        : state.products;
    const lines = scopedProducts.map((product) => ({
      id: crypto.randomUUID(),
      productId: String(product["id"]),
      productName: String(product["name"]),
      sku: String(product["sku"]),
      barcode: String(product["barcode"]),
      variantId: null,
      variantSku: null,
      variantBarcode: null,
      batchId: null,
      batchNumber: null,
      expiresAt: null,
      expectedQty: state.qtyOnHand,
      countedQty: null,
      varianceQty: 0,
      varianceValue: 0,
    }));
    const count: Record<string, unknown> = {
      id,
      locationId: body.locationId,
      scope: body.scope,
      status: "Open",
      openedAt: new Date().toISOString(),
      submittedAt: null,
      approvedAt: null,
      reviewerReason: null,
      totalLines: lines.length,
      countedLines: 0,
      uncountedExamples: lines.map((line) => ({
        lineId: line.id,
        productId: line.productId,
        productName: line.productName,
        sku: line.sku,
      })),
      version: "1",
      lines,
    };
    state.v2Counts.unshift(count);
    persistUs8TestState();
    return etaggedCount(count, 201);
  }),
  http.get("*/api/v2/counts/:id/lines", ({ params, request }) => {
    restoreUs8TestState();
    const count = state.v2Counts.find((item) => item["id"] === params["id"]);
    if (!count) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    if (count["largeCount"] === true) {
      const url = new URL(request.url);
      const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
      const pageSize = Math.max(1, Number(url.searchParams.get("pageSize") ?? 50));
      const start = (page - 1) * pageSize;
      const items = Array.from(
        { length: Math.min(pageSize, Math.max(0, 100_000 - start)) },
        (_, index) => {
          const lineNumber = start + index + 1;
          const lineId = `00000000-0000-4000-8000-${String(lineNumber).padStart(12, "0")}`;
          return {
            id: lineId,
            productId: PRODUCT_ID,
            productName: `Stress product ${String(lineNumber)}`,
            sku: `STRESS-${String(lineNumber)}`,
            barcode: `900${String(lineNumber).padStart(10, "0")}`,
            variantId: null,
            variantSku: null,
            variantBarcode: null,
            batchId: null,
            batchNumber: null,
            expiresAt: null,
            expectedQty: 1,
            countedQty: null,
            varianceQty: 0,
            varianceValue: 0,
          };
        },
      );
      const totalPages = Math.ceil(100_000 / pageSize);
      return HttpResponse.json({
        items,
        page,
        pageSize,
        totalCount: 100_000,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      });
    }
    const lines = count["lines"] as Array<Record<string, unknown>>;
    return HttpResponse.json({
      items: lines,
      page: 1,
      pageSize: 50,
      totalCount: lines.length,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    });
  }),
  http.get("*/api/v2/counts/:id", ({ params }) => {
    restoreUs8TestState();
    const count = state.v2Counts.find((item) => item["id"] === params["id"]);
    return count
      ? etaggedCount(count)
      : HttpResponse.json({ title: "Not found" }, { status: 404 });
  }),
  http.put("*/api/v2/counts/:id/lines", async ({ params, request }) => {
    const count = state.v2Counts.find((item) => item["id"] === params["id"]);
    if (!count) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const body = (await request.json()) as {
      lines: Array<{ lineId: string; countedQty: number }>;
    };
    const lines = count["lines"] as Array<Record<string, unknown>>;
    for (const update of body.lines) {
      const line = lines.find((item) => item["id"] === update.lineId);
      if (line) {
        line["countedQty"] = update.countedQty;
        line["varianceQty"] = update.countedQty - Number(line["expectedQty"]);
      }
    }
    count["countedLines"] = lines.filter((line) => line["countedQty"] != null).length;
    count["uncountedExamples"] = lines
      .filter((line) => line["countedQty"] == null)
      .map((line) => ({
        lineId: line["id"],
        productId: line["productId"],
        productName: line["productName"],
        sku: line["sku"],
      }));
    count["version"] = String(Number(count["version"]) + 1);
    persistUs8TestState();
    return etaggedCount(count);
  }),
  http.post("*/api/v2/counts/:id/submit", ({ params }) => {
    const count = state.v2Counts.find((item) => item["id"] === params["id"]);
    if (!count) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    count["status"] = "AwaitingApproval";
    count["version"] = String(Number(count["version"]) + 1);
    persistUs8TestState();
    return etaggedCount(count);
  }),
  http.post("*/api/v2/counts/:id/approve", async ({ params, request }) => {
    const count = state.v2Counts.find((item) => item["id"] === params["id"]);
    if (!count) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const body = (await request.json()) as { reason: string };
    count["status"] = "Approved";
    count["approvedAt"] = new Date().toISOString();
    count["reviewerReason"] = body.reason;
    count["version"] = String(Number(count["version"]) + 1);
    persistUs8TestState();
    return etaggedCount(count);
  }),
  http.get("*/api/v2/transfers", ({ request }) => {
    restoreUs8TestState();
    const url = new URL(request.url);
    const status = url.searchParams.get("Status");
    const items = state.v2Transfers
      .filter((transfer) => !status || transfer["status"] === status)
      .map(v2TransferSummary);
    return HttpResponse.json({
      items,
      page: 1,
      pageSize: 50,
      totalCount: items.length,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    });
  }),
  http.get("*/api/v2/transfers/:id/receipts", ({ params, request }) => {
    restoreUs8TestState();
    const all = state.v2Receipts[String(params["id"])] ?? [];
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? 1);
    const pageSize = Number(url.searchParams.get("pageSize") ?? 50);
    const items = all.slice((page - 1) * pageSize, page * pageSize);
    return HttpResponse.json({
      items,
      page,
      pageSize,
      totalCount: all.length,
      totalPages: Math.max(1, Math.ceil(all.length / pageSize)),
      hasNext: page * pageSize < all.length,
      hasPrevious: page > 1,
    });
  }),
  http.get("*/api/v2/transfers/:id", ({ params }) => {
    restoreUs8TestState();
    const transfer = state.v2Transfers.find((item) => item["id"] === params["id"]);
    return transfer
      ? etaggedTransfer(transfer)
      : HttpResponse.json({ title: "Not found" }, { status: 404 });
  }),
  http.post("*/api/v2/transfers", async ({ request }) => {
    const body = (await request.json()) as {
      fromLocationId: string;
      toLocationId: string;
      lines: Array<{
        productId: string;
        quantity: number;
        variantId?: string | null;
        batchId?: string | null;
      }>;
    };
    const transfer: Record<string, unknown> = {
      id: crypto.randomUUID(),
      fromLocationId: body.fromLocationId,
      toLocationId: body.toLocationId,
      status: "Draft",
      protocolVersion: "V2",
      version: "1",
      discrepancyReason: null,
      finalShortage: false,
      legacySummary: false,
      createdAt: new Date().toISOString(),
      lines: body.lines.map((line) => ({
        id: crypto.randomUUID(),
        productId: line.productId,
        variantId: line.variantId ?? null,
        batchId: line.batchId ?? null,
        quantityDispatched: line.quantity,
        cumulativeQuantityReceived: 0,
        outstandingQuantity: line.quantity,
      })),
    };
    state.v2Transfers.unshift(transfer);
    state.v2Receipts[String(transfer["id"])] = [];
    persistUs8TestState();
    return etaggedTransfer(transfer, 201);
  }),
  http.post("*/api/v2/transfers/:id/dispatch", ({ params }) => {
    const transfer = state.v2Transfers.find((item) => item["id"] === params["id"]);
    if (!transfer) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    transfer["status"] = "Dispatched";
    transfer["version"] = String(Number(transfer["version"]) + 1);
    persistUs8TestState();
    return etaggedTransfer(transfer);
  }),
  http.post("*/api/v2/transfers/:id/cancel", ({ params }) => {
    const transfer = state.v2Transfers.find((item) => item["id"] === params["id"]);
    if (!transfer) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    transfer["status"] = "Cancelled";
    transfer["version"] = String(Number(transfer["version"]) + 1);
    persistUs8TestState();
    return etaggedTransfer(transfer);
  }),
  http.post("*/api/v2/transfers/:id/receipts", async ({ params, request }) => {
    const transfer = state.v2Transfers.find((item) => item["id"] === params["id"]);
    if (!transfer) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const body = (await request.json()) as {
      lines: Array<{
        lineId: string;
        quantityReceived: number;
        discrepancyReason?: string | null;
      }>;
      isFinal: boolean;
      discrepancyReason?: string | null;
    };
    const transferLines = transfer["lines"] as Array<Record<string, unknown>>;
    const receiptLines = body.lines.map((line) => {
      const transferLine = transferLines.find((item) => item["id"] === line.lineId);
      const received = line.quantityReceived;
      const outstandingQuantityAfter = Math.max(
        0,
        Number(transferLine?.["outstandingQuantity"] ?? 0) - received,
      );
      if (transferLine) {
        transferLine["cumulativeQuantityReceived"] =
          Number(transferLine["cumulativeQuantityReceived"]) + received;
        transferLine["outstandingQuantity"] = outstandingQuantityAfter;
      }
      return {
        transferLineId: line.lineId,
        productId: transferLine?.["productId"],
        variantId: transferLine?.["variantId"] ?? null,
        batchId: transferLine?.["batchId"] ?? null,
        quantityReceived: received,
        outstandingQuantityAfter,
        discrepancyReason: line.discrepancyReason ?? null,
      };
    });
    const previousVersion = String(transfer["version"]);
    transfer["version"] = String(Number(previousVersion) + 1);
    const outstanding = transferLines.reduce(
      (sum, line) => sum + Number(line["outstandingQuantity"]),
      0,
    );
    transfer["status"] =
      body.isFinal || outstanding === 0
        ? outstanding > 0
          ? "ReceivedWithDiscrepancy"
          : "Received"
        : "Dispatched";
    transfer["finalShortage"] = body.isFinal && outstanding > 0;
    transfer["discrepancyReason"] = body.discrepancyReason ?? null;
    const receipt = {
      id: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      clientOperationId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      receivedBy: "owner@kwame.gh",
      discrepancyReason: body.discrepancyReason ?? null,
      isFinal: body.isFinal,
      finalShortage: body.isFinal && outstanding > 0,
      expectedTransferVersion: previousVersion,
      resultingTransferVersion: String(transfer["version"]),
      lines: receiptLines,
    };
    state.v2Receipts[String(transfer["id"])] = [
      ...(state.v2Receipts[String(transfer["id"])] ?? []),
      receipt,
    ];
    persistUs8TestState();
    return etaggedTransfer(transfer);
  }),
  http.get("*/api/v1/transfers", ({ request }) => {
    const status = new URL(request.url).searchParams.get("status");
    const items = state.transfers.filter(
      (transfer) => !status || transfer["status"] === status,
    );
    return HttpResponse.json({
      items,
      page: 1,
      pageSize: 50,
      totalCount: items.length,
    });
  }),
  http.get("*/api/v1/transfers/:id", ({ params }) => {
    const match = state.transfers.find((transfer) => transfer["id"] === params["id"]);
    return match
      ? HttpResponse.json(match)
      : HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
  }),
  http.post("*/api/v1/transfers", async ({ request }) => {
    const body = (await request.json()) as {
      fromLocationId: string;
      toLocationId: string;
      lines: { productId: string; quantity: string }[];
    };
    const transfer = {
      id: crypto.randomUUID(),
      status: "Draft",
      discrepancyReason: null,
      fromLocationId: body.fromLocationId,
      toLocationId: body.toLocationId,
      lines: body.lines.map((line) => ({
        id: crypto.randomUUID(),
        productId: line.productId,
        productName: "Sugar 1kg",
        qtyDispatched: Number(line.quantity),
        qtyReceived: null,
      })),
    };
    state.transfers = [...state.transfers, transfer];
    return HttpResponse.json(
      { id: transfer.id, status: transfer.status, discrepancyReason: null },
      { status: 201 },
    );
  }),
  http.post("*/api/v1/transfers/:id/dispatch", ({ params }) => {
    state.transfers = state.transfers.map((transfer) => {
      if (transfer["id"] !== params["id"]) return transfer;
      const qty =
        (transfer["lines"] as { qtyDispatched: number }[])[0]?.qtyDispatched ?? 0;
      state.qtyOnHand -= qty;
      state.qtyInTransit += qty;
      return { ...transfer, status: "Dispatched" };
    });
    return HttpResponse.json({
      id: params["id"],
      status: "Dispatched",
      discrepancyReason: null,
    });
  }),
  http.post("*/api/v1/transfers/:id/receive", async ({ params, request }) => {
    const body = (await request.json()) as {
      lines: { lineId: string; quantityReceived: string }[];
      discrepancyReason?: string;
    };
    const received = Number(body.lines[0]?.quantityReceived ?? 0);
    state.transfers = state.transfers.map((transfer) => {
      if (transfer["id"] !== params["id"]) return transfer;
      const lines = (
        transfer["lines"] as {
          id: string;
          qtyDispatched: number;
          productId: string;
          productName: string;
        }[]
      ).map((line) => ({ ...line, qtyReceived: received }));
      const dispatched = lines[0]?.qtyDispatched ?? 0;
      state.qtyInTransit -= dispatched;
      const status = received === dispatched ? "Received" : "ReceivedWithDiscrepancy";
      return {
        ...transfer,
        status,
        discrepancyReason: body.discrepancyReason ?? null,
        lines,
      };
    });
    const updated = state.transfers.find((transfer) => transfer["id"] === params["id"]);
    return HttpResponse.json({
      id: params["id"],
      status: updated?.["status"] ?? "Received",
      discrepancyReason: updated?.["discrepancyReason"] ?? null,
    });
  }),

  http.post("*/api/v1/counts", async ({ request }) => {
    const body = (await request.json()) as {
      locationId: string;
      scope: string;
      productIds: string[];
    };
    const count = {
      id: crypto.randomUUID(),
      scope: body.scope,
      status: "Open",
      locationId: body.locationId,
      lines: [
        {
          id: crypto.randomUUID(),
          productId: body.productIds[0] ?? PRODUCT_ID,
          expectedQty: state.qtyOnHand,
          countedQty: null,
          varianceQty: 0,
          varianceValue: 0,
        },
      ],
    };
    state.counts = [...state.counts, count];
    return HttpResponse.json(count, {
      status: 201,
      headers: { ETag: `"count-${count.id}"` },
    });
  }),
  http.get("*/api/v1/counts/:id", ({ params }) => {
    const match = state.counts.find((count) => count["id"] === params["id"]);
    return match
      ? HttpResponse.json(match, {
          headers: { ETag: `"count-${String(params["id"])}"` },
        })
      : HttpResponse.json({ title: "Not found", status: 404 }, { status: 404 });
  }),
  http.put("*/api/v1/counts/:id/lines", async ({ params, request }) => {
    const body = (await request.json()) as {
      lines: { lineId: string; countedQty: string }[];
    };
    state.counts = state.counts.map((count) => {
      if (count["id"] !== params["id"]) return count;
      const counted = Number(body.lines[0]?.countedQty ?? 0);
      const lines = (
        count["lines"] as {
          id: string;
          productId: string;
          expectedQty: number;
        }[]
      ).map((line) => ({
        ...line,
        countedQty: counted,
        varianceQty: counted - line.expectedQty,
        varianceValue: (counted - line.expectedQty) * 6,
      }));
      return { ...count, lines };
    });
    const match = state.counts.find((count) => count["id"] === params["id"]);
    return HttpResponse.json(match, {
      headers: { ETag: `"count-${String(params["id"])}-2"` },
    });
  }),
  http.post("*/api/v1/counts/:id/submit", ({ params }) => {
    state.counts = state.counts.map((count) =>
      count["id"] === params["id"] ? { ...count, status: "Submitted" } : count,
    );
    return HttpResponse.json(
      state.counts.find((count) => count["id"] === params["id"]),
    );
  }),
  http.post("*/api/v1/counts/:id/approve", ({ params }) => {
    const match = state.counts.find((count) => count["id"] === params["id"]);
    const line = (
      match?.["lines"] as { varianceQty: number; productId: string }[] | undefined
    )?.[0];
    if (line) state.qtyOnHand += line.varianceQty;
    state.counts = state.counts.map((count) =>
      count["id"] === params["id"] ? { ...count, status: "Approved" } : count,
    );
    return HttpResponse.json(
      state.counts.find((count) => count["id"] === params["id"]),
    );
  }),
  http.post("*/api/v1/counts/:id/reject", ({ params }) => {
    state.counts = state.counts.map((count) =>
      count["id"] === params["id"] ? { ...count, status: "Rejected" } : count,
    );
    return HttpResponse.json(
      state.counts.find((count) => count["id"] === params["id"]),
    );
  }),

  http.get("*/api/v1/alerts", () =>
    HttpResponse.json([
      {
        id: "33333333-3333-4333-8333-333333333301",
        type: "LowStock",
        title: "Sugar 1kg is below reorder",
        body: "Qty on hand is low.",
        channel: "InApp",
        lastRaisedAt: new Date().toISOString(),
        resolvedAt: null,
      },
    ]),
  ),
  http.get("*/api/v1/reorder/suggestions", () =>
    HttpResponse.json({
      items: [
        {
          productId: PRODUCT_ID,
          productName: "Sugar 1kg",
          sku: "SUG-001",
          supplierId: "44444444-4444-4444-8444-444444444401",
          supplierName: "Tema Wholesale",
          currentStock: state.qtyOnHand,
          reorderPoint: 5,
          suggestedQty: 20,
          leadTimeDays: 3,
          unitCost: 6,
        },
      ],
    }),
  ),

  http.get("*/api/v1/suppliers", () => HttpResponse.json(state.suppliers)),
  http.post("*/api/v1/suppliers", async ({ request }) => {
    const body = (await request.json()) as {
      name: string;
      email?: string;
      phone?: string;
    };
    const supplier = {
      id: crypto.randomUUID(),
      name: body.name,
      email: body.email ?? null,
      phone: body.phone ?? null,
    };
    state.suppliers.push(supplier);
    return HttpResponse.json(supplier, { status: 201 });
  }),
  http.get("*/api/v1/suppliers/:id/products", () =>
    HttpResponse.json(state.supplierProducts),
  ),
  http.put("*/api/v1/suppliers/:id/products", async ({ request }) => {
    state.supplierProducts = (await request.json()) as typeof state.supplierProducts;
    return new HttpResponse(null, { status: 204 });
  }),
  http.get("*/api/v1/suppliers/:id/orders", ({ params }) =>
    HttpResponse.json(
      state.purchaseOrders.filter((order) => order.supplierId === params["id"]),
    ),
  ),
  http.get("*/api/v1/suppliers/:id/performance", () =>
    HttpResponse.json({ onTimeRate: 0.92, fillRate: 0.97, averageLeadTimeDays: 3 }),
  ),

  http.post("*/api/v1/reorder/suggestions/apply", async ({ request }) => {
    const body = (await request.json()) as {
      deliverToLocationId: string;
      selections: Array<{
        productId: string;
        supplierId: string;
        qty: number;
        unitCost: number;
      }>;
    };
    const bySupplier = new Map<string, typeof body.selections>();
    for (const selection of body.selections) {
      const current = bySupplier.get(selection.supplierId) ?? [];
      current.push(selection);
      bySupplier.set(selection.supplierId, current);
    }
    const created = [...bySupplier.entries()].map(([supplierId, selections]) => {
      const lines = selections.map((selection) => ({
        id: crypto.randomUUID(),
        productId: selection.productId,
        variantId: null,
        description: "Reorder item",
        orderedQty: selection.qty,
        receivedQty: 0,
        damagedQty: 0,
        unitCost: selection.unitCost,
      }));
      const order = {
        id: crypto.randomUUID(),
        supplierId,
        deliverToLocationId: body.deliverToLocationId,
        status: "Draft",
        origin: "ReorderSuggestion",
        originReferenceId: null,
        requiredBy: null,
        notes: null,
        total: lines.reduce((sum, line) => sum + line.orderedQty * line.unitCost, 0),
        lines,
      };
      state.purchaseOrders.unshift(order);
      return order;
    });
    return HttpResponse.json(created);
  }),

  http.get("*/api/v1/purchase-orders/:id", ({ params }) => {
    const id = String(params["id"]);
    let order = state.purchaseOrders.find((item) => item.id === id);
    if (!order && id === "55555555-5555-4555-8555-555555555555") {
      order = {
        id,
        supplierId: state.suppliers[0]?.id ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        deliverToLocationId: LOCATION_ID,
        status: "PartiallyReceived",
        origin: "Manual",
        originReferenceId: null,
        requiredBy: null,
        notes: "Saved for refresh check",
        total: 120,
        etag: 'W/"e2e-order-version"',
        lines: [
          {
            id: "66666666-6666-4666-8666-666666666666",
            productId: PRODUCT_ID,
            variantId: null,
            description: "Sugar 1kg",
            orderedQty: 20,
            receivedQty: 6,
            damagedQty: 0,
            unitCost: 6,
          },
        ],
      };
      state.purchaseOrders.push(order);
    }
    if (!order)
      return HttpResponse.json(
        { title: "Purchase order not found", status: 404 },
        { status: 404 },
      );
    const supplierName =
      state.suppliers.find((item) => item.id === order.supplierId)?.name ??
      "Unknown supplier";
    const locationName =
      state.locations.find((item) => item.id === order.deliverToLocationId)?.name ??
      "Unknown location";
    return HttpResponse.json(
      {
        id: order.id,
        supplierId: order.supplierId,
        supplierName,
        deliverToLocationId: order.deliverToLocationId,
        locationName,
        status: order.status,
        origin: order.origin,
        originReferenceId: order.originReferenceId,
        requiredBy: order.requiredBy,
        notes: order.notes,
        total: order.total,
        version: (order.etag ?? '"po-v1"').replace(/^W?"|"$/g, ""),
        lines: order.lines.map((line) => ({
          ...line,
          outstandingQty: Math.max(
            0,
            line.orderedQty - line.receivedQty - line.damagedQty,
          ),
          lineTotal: line.orderedQty * line.unitCost,
        })),
        history: ["Created", "Sent"],
        allowedActions: ["receive", "closeShort"],
        receipts: [
          {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            number: "GR-E2E",
            occurredAt: "2026-01-01T00:00:00Z",
            status: "Recorded",
          },
        ],
        invoices: [
          {
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            number: "SI-E2E",
            occurredAt: "2026-01-02T00:00:00Z",
            status: "PriceVariance",
          },
        ],
      },
      { headers: { ETag: 'W/"e2e-order-version"' } },
    );
  }),
  http.get("*/api/v1/goods-receipts/:id", ({ params }) => {
    const created = state.goodsReceipts.find((item) => item.id === params["id"]);
    if (created) {
      const order = state.purchaseOrders.find(
        (item) => item.id === created.purchaseOrderId,
      );
      const receiptVersion = "e2e-receipt-v1";
      return HttpResponse.json(
        {
          id: created.id,
          receiptNumber: created.receiptNumber,
          purchaseOrderId: created.purchaseOrderId,
          purchaseOrderNumber: created.purchaseOrderId.slice(0, 8),
          supplierId: order?.supplierId ?? state.suppliers[0]?.id,
          supplierName:
            state.suppliers.find((item) => item.id === order?.supplierId)?.name ??
            "Tema Wholesale",
          locationId: created.locationId,
          locationName:
            state.locations.find((item) => item.id === created.locationId)?.name ??
            "Main Shop",
          receivedAt: new Date().toISOString(),
          receivedBy: "owner@kwame.gh",
          notes: null,
          version: receiptVersion,
          lines: created.lines.map((line) => ({
            ...line,
            purchaseOrderLineId: line["purchaseOrderLineId"],
            productId:
              line["productId"] ??
              order?.lines.find((item) => item.id === line["purchaseOrderLineId"])
                ?.productId,
            productName: "Sugar 1kg",
            variantId: null,
            batchId: null,
            expiresAt: line["expiresAt"] ?? null,
            receivedQty: String(Number(line["qtyReceived"] ?? 0)),
            damagedQty: String(Number(line["qtyDamaged"] ?? 0)),
            acceptedQty: String(Number(line["qtyReceived"] ?? 0)),
            unitCost: String(Number(line["unitCost"] ?? 0)),
          })),
          invoices: [],
        },
        { headers: { ETag: `W/"${receiptVersion}"` } },
      );
    }
    if (params["id"] !== "dddddddd-dddd-4ddd-8ddd-dddddddddddd") {
      return HttpResponse.json(
        { title: "Goods receipt not found", status: 404 },
        { status: 404 },
      );
    }
    return HttpResponse.json(
      {
        id: params["id"],
        receiptNumber: "GR-E2E",
        purchaseOrderId: "55555555-5555-4555-8555-555555555555",
        purchaseOrderNumber: "PO-55555555",
        supplierId: state.suppliers[0]?.id ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        supplierName: state.suppliers[0]?.name ?? "Tema Wholesale",
        locationId: LOCATION_ID,
        locationName:
          state.locations.find((item) => item.id === LOCATION_ID)?.name ?? "Main Shop",
        receivedAt: "2026-01-01T00:00:00Z",
        receivedBy: "owner@kwame.gh",
        notes: null,
        version: "e2e-receipt-v1",
        lines: [
          {
            id: "dddddddd-dddd-4ddd-8ddd-ddddddddddde",
            purchaseOrderLineId: "66666666-6666-4666-8666-666666666666",
            productId: PRODUCT_ID,
            productName: "Sugar 1kg",
            variantId: null,
            batchId: null,
            batchNumber: "SUG-LOT-1",
            expiresAt: "2027-01-01T00:00:00Z",
            receivedQty: "6",
            damagedQty: "0",
            acceptedQty: "6",
            unitCost: "6.00",
          },
        ],
        invoices: [
          {
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            number: "SI-E2E",
            occurredAt: "2026-01-02T00:00:00Z",
            status: "PriceVariance",
          },
        ],
      },
      { headers: { ETag: 'W/"e2e-receipt-v1"' } },
    );
  }),
  http.get("*/api/v1/supplier-invoices/:id", ({ params }) => {
    if (params["id"] !== "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee") {
      return HttpResponse.json(
        { title: "Supplier invoice not found", status: 404 },
        { status: 404 },
      );
    }
    return HttpResponse.json(
      {
        id: params["id"],
        supplierId: state.suppliers[0]?.id ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        supplierName: state.suppliers[0]?.name ?? "Tema Wholesale",
        purchaseOrderId: "55555555-5555-4555-8555-555555555555",
        purchaseOrderNumber: "PO-55555555",
        invoiceNumber: "SI-E2E",
        invoiceDate: "2026-01-02T00:00:00Z",
        totalAmount: "39.00",
        hasPriceVariance: true,
        notes: null,
        version: "e2e-invoice-v1",
        lines: [
          {
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef",
            productId: PRODUCT_ID,
            productName: "Sugar 1kg",
            variantId: null,
            quantity: "6",
            unitPrice: "6.50",
            orderedUnitCost: "6.00",
            varianceAmount: "3.00",
            hasVariance: true,
          },
        ],
      },
      { headers: { ETag: 'W/"e2e-invoice-v1"' } },
    );
  }),
  http.get("*/api/v1/purchase-orders", ({ request }) => {
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const items = status
      ? state.purchaseOrders.filter((order) => order.status === status)
      : state.purchaseOrders;
    return HttpResponse.json({
      items,
      page: 1,
      pageSize: 50,
      totalCount: items.length,
    });
  }),
  http.post("*/api/v1/purchase-orders", async ({ request }) => {
    const body = (await request.json()) as {
      supplierId: string;
      deliverToLocationId: string;
      origin?: string | number;
      notes?: string;
      lines: Array<{
        productId: string;
        description: string;
        orderedQty: number;
        unitCost: number;
      }>;
    };
    const lines = body.lines.map((line) => ({
      id: crypto.randomUUID(),
      productId: line.productId,
      variantId: null,
      description: line.description,
      orderedQty: line.orderedQty,
      receivedQty: 0,
      damagedQty: 0,
      unitCost: line.unitCost,
    }));
    const origin =
      body.origin === 1 || body.origin === "ReorderSuggestion"
        ? "ReorderSuggestion"
        : "Manual";
    const order = {
      id: crypto.randomUUID(),
      supplierId: body.supplierId,
      deliverToLocationId: body.deliverToLocationId,
      status: "Draft",
      origin,
      originReferenceId: null,
      requiredBy: null,
      notes: body.notes ?? null,
      total: lines.reduce((sum, line) => sum + line.orderedQty * line.unitCost, 0),
      lines,
      etag: '"po-v1"',
    };
    state.purchaseOrders.unshift(order);
    return HttpResponse.json(order, {
      status: 201,
      headers: { ETag: '"po-v1"' },
    });
  }),
  http.patch("*/api/v1/purchase-orders/:id", async ({ params, request }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const ifMatch = request.headers.get("If-Match");
    const currentEtag = (order as { etag?: string }).etag ?? '"po-v1"';
    if (ifMatch && ifMatch !== currentEtag) {
      return HttpResponse.json({ title: "Precondition Failed" }, { status: 412 });
    }
    const body = (await request.json()) as { notes?: string | null };
    if (body.notes !== undefined) order.notes = body.notes;
    (order as { etag?: string }).etag = '"po-v2"';
    return HttpResponse.json(order, { headers: { ETag: '"po-v2"' } });
  }),
  http.post("*/api/v1/purchase-orders/:id/submit", ({ params }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    order.status = order.total > 5000 ? "AwaitingApproval" : "Sent";
    return HttpResponse.json(order);
  }),
  http.post("*/api/v1/purchase-orders/:id/approve", ({ params }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    order.status = "Sent";
    return HttpResponse.json(order);
  }),
  http.post("*/api/v1/purchase-orders/:id/reject", ({ params }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    order.status = "Cancelled";
    return HttpResponse.json(order);
  }),
  http.post("*/api/v1/purchase-orders/:id/cancel", async ({ params, request }) => {
    const body = (await request.json()) as { reason?: string };
    if (!body.reason) {
      return HttpResponse.json({ title: "Reason required" }, { status: 400 });
    }
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    order.status = "Cancelled";
    return HttpResponse.json(order);
  }),
  http.post("*/api/v1/purchase-orders/:id/send", ({ params }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    order.status = "Sent";
    return HttpResponse.json({ sent: true, to: "buyer@supplier.gh" });
  }),
  http.get(
    "*/api/v1/purchase-orders/:id/pdf",
    () =>
      new HttpResponse("%PDF-1.4 mock", {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      }),
  ),
  http.post("*/api/v1/purchase-orders/:id/receipts", async ({ params, request }) => {
    const body = (await request.json()) as {
      locationId: string;
      lines: Array<{
        purchaseOrderLineId: string;
        qtyReceived: number;
        qtyDamaged: number;
        unitCost: number;
        batchNumber?: string;
      }>;
    };
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    for (const incoming of body.lines) {
      const line = order.lines.find((row) => row.id === incoming.purchaseOrderLineId);
      if (!line) continue;
      line.receivedQty += incoming.qtyReceived;
      line.damagedQty += incoming.qtyDamaged;
      state.qtyOnHand += incoming.qtyReceived;
    }
    const complete = order.lines.every(
      (line) => line.receivedQty + line.damagedQty >= line.orderedQty,
    );
    order.status = complete ? "FullyReceived" : "PartiallyReceived";
    const receipt = {
      id: crypto.randomUUID(),
      receiptNumber: `GR-${String(state.goodsReceipts.length + 1)}`,
      purchaseOrderId: order.id,
      locationId: body.locationId,
      purchaseOrderStatus: order.status,
      lines: body.lines.map((line) => ({
        id: crypto.randomUUID(),
        ...line,
        acceptedQty: line.qtyReceived,
      })),
    };
    state.goodsReceipts.push(receipt);
    return HttpResponse.json(receipt);
  }),
  http.post("*/api/v2/purchase-orders/:id/receipts", async ({ params, request }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const currentEtag = order.etag ?? '"po-v1"';
    if (request.headers.get("If-Match") !== currentEtag) {
      return HttpResponse.json({ title: "Precondition Failed" }, { status: 412 });
    }
    const body = (await request.json()) as {
      locationId: string;
      lines: Array<{
        purchaseOrderLineId: string;
        qtyReceived: number;
        qtyDamaged: number;
        unitCost: number;
        batchNumber?: string;
        expiresAt?: string;
      }>;
    };
    for (const incoming of body.lines) {
      const line = order.lines.find((row) => row.id === incoming.purchaseOrderLineId);
      if (!line) continue;
      line.receivedQty += incoming.qtyReceived;
      line.damagedQty += incoming.qtyDamaged;
      state.qtyOnHand += incoming.qtyReceived;
    }
    const complete = order.lines.every(
      (line) => line.receivedQty + line.damagedQty >= line.orderedQty,
    );
    order.status = complete ? "FullyReceived" : "PartiallyReceived";
    const versionNumber = Number.parseInt(currentEtag.replace(/\D/g, ""), 10) + 1;
    const version = `po-v${String(Number.isFinite(versionNumber) ? versionNumber : 2)}`;
    order.etag = `"${version}"`;
    const receipt = {
      id: crypto.randomUUID(),
      receiptNumber: `GR-${String(state.goodsReceipts.length + 1)}`,
      purchaseOrderId: order.id,
      locationId: body.locationId,
      purchaseOrderStatus: order.status,
      lines: body.lines.map((line) => ({ id: crypto.randomUUID(), ...line })),
    };
    state.goodsReceipts.push(receipt);
    return HttpResponse.json({
      result: receipt,
      version,
      operationId: crypto.randomUUID(),
    });
  }),
  http.post("*/api/v1/purchase-orders/:id/close-short", async ({ params, request }) => {
    const body = (await request.json()) as { reason?: string };
    if (!body.reason?.trim()) {
      return HttpResponse.json({ title: "Reason required" }, { status: 400 });
    }
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    order.status = "Closed";
    return HttpResponse.json(order);
  }),
  http.post("*/api/v2/purchase-orders/:id/close-short", async ({ params, request }) => {
    const order = state.purchaseOrders.find((row) => row.id === params["id"]);
    if (!order) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const body = (await request.json()) as { reason?: string };
    if (!body.reason?.trim()) {
      return HttpResponse.json({ title: "Reason required" }, { status: 400 });
    }
    const currentEtag = order.etag ?? '"po-v1"';
    if (request.headers.get("If-Match") !== currentEtag) {
      return HttpResponse.json({ title: "Precondition Failed" }, { status: 412 });
    }
    const currentVersion = Number.parseInt(currentEtag.replace(/\D/g, ""), 10);
    const version = String(Number.isFinite(currentVersion) ? currentVersion + 1 : 2);
    order.status = "ClosedShort";
    order.etag = `"po-v${version}"`;
    return HttpResponse.json({
      result: order,
      version: `po-v${version}`,
      operationId: crypto.randomUUID(),
    });
  }),
  http.post("*/api/v1/supplier-invoices", async ({ request }) => {
    const body = (await request.json()) as {
      supplierId: string;
      purchaseOrderId?: string;
      invoiceNumber: string;
      lines: Array<{ productId: string; qty: number; unitPrice: number }>;
    };
    const order = state.purchaseOrders.find((row) => row.id === body.purchaseOrderId);
    const lines = body.lines.map((line) => {
      const ordered = order?.lines.find((row) => row.productId === line.productId);
      const orderedUnitCost = ordered?.unitCost ?? null;
      return {
        productId: line.productId,
        unitPrice: line.unitPrice,
        orderedUnitCost,
        hasVariance: orderedUnitCost != null && orderedUnitCost !== line.unitPrice,
      };
    });
    return HttpResponse.json({
      id: crypto.randomUUID(),
      invoiceNumber: body.invoiceNumber,
      hasPriceVariance: lines.some((line) => line.hasVariance),
      lines,
    });
  }),
  http.post("*/api/v2/supplier-invoices", async ({ request }) => {
    const body = (await request.json()) as {
      supplierId: string;
      purchaseOrderId: string;
      invoiceNumber: string;
      invoiceDate: string;
      lines: Array<{ productId: string; qty: number; unitPrice: number }>;
    };
    const order = state.purchaseOrders.find((item) => item.id === body.purchaseOrderId);
    if (!order)
      return HttpResponse.json({ title: "Purchase order not found" }, { status: 404 });
    const currentEtag = order.etag ?? '"po-v1"';
    if (request.headers.get("If-Match") !== currentEtag) {
      return HttpResponse.json({ title: "Precondition Failed" }, { status: 412 });
    }
    const lines = body.lines.map((line) => {
      const orderedUnitCost =
        order.lines.find((item) => item.productId === line.productId)?.unitCost ?? null;
      return {
        productId: line.productId,
        unitPrice: line.unitPrice,
        orderedUnitCost,
        hasVariance: orderedUnitCost !== null && orderedUnitCost !== line.unitPrice,
      };
    });
    const versionNumber = Number.parseInt(currentEtag.replace(/\D/g, ""), 10) + 1;
    const version = `po-v${String(Number.isFinite(versionNumber) ? versionNumber : 2)}`;
    order.etag = `"${version}"`;
    return HttpResponse.json({
      result: {
        id: crypto.randomUUID(),
        invoiceNumber: body.invoiceNumber,
        hasPriceVariance: lines.some((line) => line.hasVariance),
        lines,
      },
      version,
      operationId: crypto.randomUUID(),
    });
  }),
  http.post("*/api/v2/goods-receipts/:id/landed-costs", async ({ params, request }) => {
    const body = (await request.json()) as { totalAmount: number };
    const receipt = state.goodsReceipts.find((item) => item.id === params["id"]);
    if (!receipt) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const first = receipt.lines[0];
    if (!first)
      return HttpResponse.json({ title: "Receipt has no lines" }, { status: 400 });
    const quantity = Number(first["qtyReceived"] ?? 1) || 1;
    const baseCost = Number(first["unitCost"] ?? 6);
    const version = "e2e-receipt-v2";
    return HttpResponse.json({
      result: {
        goodsReceiptId: receipt.id,
        lines: [
          {
            goodsReceiptLineId: first["id"],
            productId:
              first["productId"] ??
              state.purchaseOrders
                .find((order) => order.id === receipt.purchaseOrderId)
                ?.lines.find((line) => line.id === first["purchaseOrderLineId"])
                ?.productId,
            allocatedAmount: body.totalAmount,
            newUnitCost: Number((baseCost + body.totalAmount / quantity).toFixed(4)),
          },
        ],
      },
      version,
      operationId: crypto.randomUUID(),
    });
  }),
  http.post("*/api/v1/goods-receipts/:id/landed-costs", async ({ params, request }) => {
    const body = (await request.json()) as { costType: string; totalAmount: number };
    const receipt = state.goodsReceipts.find((row) => row.id === params["id"]);
    if (!receipt) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const first = receipt.lines[0] as
      | { id?: string; qtyReceived?: number; unitCost?: number; productId?: string }
      | undefined;
    const allocated = body.totalAmount;
    const qty = first?.qtyReceived || 1;
    const baseCost = first?.unitCost ?? 6;
    return HttpResponse.json({
      goodsReceiptId: receipt.id,
      lines: [
        {
          goodsReceiptLineId: first?.id ?? crypto.randomUUID(),
          productId: first?.productId ?? PRODUCT_ID,
          allocatedAmount: allocated,
          newUnitCost: Number((baseCost + allocated / qty).toFixed(4)),
        },
      ],
    });
  }),

  http.get("*/api/v1/dashboard", () =>
    HttpResponse.json({
      sales: { today: 120, sameDayLastWeek: 90, detailUrl: "/api/v1/reports/sales" },
      transactionCount: {
        today: 4,
        sameDayLastWeek: 3,
        detailUrl: "/api/v1/reports/sales",
      },
      averageBasket: {
        today: 30,
        sameDayLastWeek: 28,
        detailUrl: "/api/v1/reports/sales",
      },
      itemsSold: { today: 12, sameDayLastWeek: 10, detailUrl: "/api/v1/reports/sales" },
      cashInDrawer: {
        today: 80,
        sameDayLastWeek: 70,
        detailUrl: "/api/v1/reports/staff",
      },
      lowStockWarnings: 1,
      expiryWarnings: 0,
      topSellers: [
        {
          productId: PRODUCT_ID,
          productName: "Sugar 1kg",
          quantity: 8,
          sales: 80,
          detailUrl: "/api/v1/reports/sales",
        },
      ],
      grossProfit: 40,
    }),
  ),
  http.get("*/api/v1/reports/sales", () =>
    HttpResponse.json({
      totalSales: 140,
      transactions: 2,
      rows: [
        {
          saleId: SALE_ID,
          occurredAt: new Date().toISOString(),
          locationId: LOCATION_ID,
          staffId: USER_ID,
          subtotal: 100,
          discount: 0,
          tax: 20,
          total: 120,
          status: "Completed",
        },
        {
          saleId: "a8888888-8888-4888-8888-888888888888",
          occurredAt: new Date().toISOString(),
          locationId: LOCATION_ID,
          staffId: USER_ID,
          subtotal: 10,
          discount: 0,
          tax: 0,
          total: 10,
          status: "Completed",
        },
      ],
    }),
  ),
  http.get("*/api/v1/reports/profit", () =>
    HttpResponse.json({
      grossProfit: 40,
      rows: [
        {
          productId: PRODUCT_ID,
          productName: "Sugar 1kg",
          revenue: 120,
          cost: 80,
          grossProfit: 40,
        },
      ],
    }),
  ),
  http.get("*/api/v1/reports/stock", () =>
    HttpResponse.json({
      totalValue: 60,
      rows: [
        {
          productId: PRODUCT_ID,
          productName: "Sugar 1kg",
          locationId: LOCATION_ID,
          onHand: 10,
          unitCost: 6,
          value: 60,
        },
      ],
    }),
  ),
  http.get("*/api/v1/reports/purchasing", () =>
    HttpResponse.json({
      rows: [
        {
          purchaseOrderId: "55555555-5555-4555-8555-555555555555",
          supplierId: "44444444-4444-4444-8444-444444444401",
          supplierName: "Tema Wholesale",
          status: "Sent",
          requiredBy: null,
          orderedValue: 120,
          outstandingQuantity: 10,
        },
      ],
    }),
  ),
  http.get("*/api/v1/reports/staff", () =>
    HttpResponse.json({
      rows: [{ staffId: USER_ID, transactions: 4, sales: 120, discounts: 0, voids: 0 }],
    }),
  ),
  http.get("*/api/v1/reports/tax", () =>
    HttpResponse.json({
      from: new Date().toISOString(),
      to: new Date().toISOString(),
      totalTax: 20,
      components: [{ code: "GH-STD", name: "Standard VAT", rate: 0.15, amount: 20 }],
    }),
  ),
  http.get("*/api/v1/reports/schedules", () =>
    HttpResponse.json({
      items: state.reportSchedules.map((schedule) => ({
        ...schedule,
        isEnabled: schedule.isEnabled ?? schedule.isActive,
        version: schedule.version ?? 1,
        timeZoneId: schedule.timeZoneId ?? "UTC",
      })),
      totalCount: state.reportSchedules.length,
    }),
  ),
  http.post("*/api/v1/reports/schedules", async ({ request }) => {
    const body = (await request.json()) as {
      reportType: string;
      cadence: string;
      format: string;
      recipients: string[];
      timeZoneId?: string;
    };
    const schedule = {
      id: crypto.randomUUID(),
      reportType: body.reportType,
      cadence: body.cadence,
      format: body.format,
      recipients: body.recipients,
      nextRunAt: new Date(Date.now() + 86_400_000).toISOString(),
      isActive: true,
      isEnabled: true,
      version: 1,
      timeZoneId: body.timeZoneId ?? "UTC",
    };
    state.reportSchedules.unshift(schedule);
    return HttpResponse.json(schedule, { status: 201 });
  }),
  http.get("*/api/v1/reports/schedules/:id", ({ params }) => {
    const schedule = state.reportSchedules.find((row) => row.id === params["id"]);
    if (!schedule) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    return HttpResponse.json({
      ...schedule,
      isEnabled: schedule.isEnabled ?? schedule.isActive,
      version: schedule.version ?? 1,
      timeZoneId: schedule.timeZoneId ?? "UTC",
    });
  }),
  http.patch("*/api/v1/reports/schedules/:id", async ({ params, request }) => {
    const schedule = state.reportSchedules.find((row) => row.id === params["id"]);
    if (!schedule) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const body = (await request.json()) as {
      reportType: string;
      cadence: string;
      format: string;
      recipients: string[];
      timeZoneId: string;
      isEnabled: boolean;
      expectedVersion: number;
    };
    if ((schedule.version ?? 1) !== body.expectedVersion)
      return HttpResponse.json({ title: "Schedule changed" }, { status: 409 });
    Object.assign(schedule, body, {
      isActive: body.isEnabled,
      version: body.expectedVersion + 1,
      nextRunAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    return HttpResponse.json(schedule);
  }),
  http.delete("*/api/v1/reports/schedules/:id", ({ params }) => {
    const schedule = state.reportSchedules.find((row) => row.id === params["id"]);
    if (!schedule) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    schedule.isActive = false;
    return HttpResponse.json(true);
  }),
  http.get("*/api/v1/reports/:reportType/export", () => {
    const jobId = crypto.randomUUID();
    state.exportJobs[jobId] = { status: "Pending", attempts: 0 };
    return HttpResponse.json({ jobId, status: "Pending" }, { status: 202 });
  }),
  http.get("*/api/v1/reports/export-jobs/:id", ({ params }) => {
    const job = state.exportJobs[String(params["id"])];
    if (!job) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    job.attempts += 1;
    if (job.attempts < 2) {
      return HttpResponse.json(
        { jobId: params["id"], status: "Pending" },
        { status: 202 },
      );
    }
    job.status = "Ready";
    return new HttpResponse("sale_id,total\n1,120\n", {
      status: 200,
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": 'attachment; filename="sales.csv"',
      },
    });
  }),
  http.get(
    "*/api/v1/export/stock",
    () =>
      new HttpResponse("product,on_hand\nSugar,10\n", {
        headers: { "Content-Type": "text/csv" },
      }),
  ),
  http.get("*/api/v1/notifications", () =>
    HttpResponse.json({
      items: state.notifications.map((item) => ({
        ...item,
        type: notificationTypeNumber(item.type),
        channel: notificationChannelNumber(item.channel),
      })),
      totalCount: state.notifications.length,
    }),
  ),
  http.post("*/api/v1/notifications/:id/read", ({ params }) => {
    const item = state.notifications.find((row) => row.id === params["id"]);
    if (!item) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    item.isRead = true;
    return HttpResponse.json(true);
  }),
  http.post("*/api/v1/notifications/read-all", () => {
    let count = 0;
    for (const item of state.notifications) {
      if (!item.isRead) {
        item.isRead = true;
        count += 1;
      }
    }
    return HttpResponse.json(count);
  }),
  http.get("*/api/v1/notification-preferences", () =>
    HttpResponse.json(
      state.notificationPreferences.map((item) => ({
        ...item,
        type: notificationTypeNumber(item.type),
        channel: notificationChannelNumber(item.channel),
      })),
    ),
  ),
  http.put("*/api/v1/notification-preferences", async ({ request }) => {
    const body = (await request.json()) as {
      preferences?: typeof state.notificationPreferences;
    };
    if (body.preferences) state.notificationPreferences = body.preferences;
    return HttpResponse.json(
      state.notificationPreferences.map((item) => ({
        ...item,
        type: notificationTypeNumber(item.type),
        channel: notificationChannelNumber(item.channel),
      })),
    );
  }),

  http.post("*/__test__/us9/seed-active-staff", () => {
    const cashier = state.staffUsers.find((user) => user.email === "cashier@kwame.gh");
    if (!cashier) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    cashier.status = "Active";
    cashier.allowedActions = ["deactivate"];
    return HttpResponse.json({ seeded: true });
  }),
  http.get("*/api/v1/users", () => HttpResponse.json(state.staffUsers)),
  http.get("*/api/v1/roles", () => HttpResponse.json(state.roles)),
  http.post("*/api/v1/users/invitations", async ({ request }) => {
    const body = (await request.json()) as {
      email: string;
      roleId?: string;
      locationScope?: string;
    };
    if (state.staffUsers.length >= 20) {
      return HttpResponse.json({ title: "Invitation limit" }, { status: 422 });
    }
    const id = crypto.randomUUID();
    const token = `invite-${id.slice(0, 8)}`;
    state.inviteTokens[id] = token;
    state.staffUsers.push({
      id,
      email: body.email,
      name: null,
      roleId:
        body.roleId ?? state.roles.find((role) => role.name === "Cashier")?.id ?? null,
      locationScope: body.locationScope ?? null,
      status: "Invited",
      isOwner: false,
    });
    state.auditLog.unshift({
      id: crypto.randomUUID(),
      actor: "owner@kwame.gh",
      action: "UserInvited",
      target: body.email,
      reason: null,
      occurredAt: new Date().toISOString(),
    });
    return HttpResponse.json({ id, token }, { status: 201 });
  }),
  http.post("*/api/v1/users/invitations/:id/accept", async ({ params, request }) => {
    const body = (await request.json()) as { token?: string; password?: string };
    const user = state.staffUsers.find((row) => row.id === params["id"]);
    if (!user || user.status !== "Invited") {
      return HttpResponse.json({ title: "Not found" }, { status: 404 });
    }
    if (!body.token || state.inviteTokens[user.id] !== body.token || !body.password) {
      return HttpResponse.json({ title: "Invalid token" }, { status: 400 });
    }
    user.status = "Active";
    return new HttpResponse(null, { status: 204 });
  }),
  http.patch("*/api/v1/users/:id", async ({ params, request }) => {
    const user = state.staffUsers.find((row) => row.id === params["id"]);
    if (!user) return HttpResponse.json({ title: "Not found" }, { status: 404 });
    const body = (await request.json()) as {
      roleId?: string;
      locationScope?: string;
      status?: string;
    };
    if (user.isOwner && body.status === "Inactive") {
      return HttpResponse.json({ title: "Sole owner" }, { status: 409 });
    }
    if (body.roleId !== undefined) user.roleId = body.roleId;
    if (body.locationScope !== undefined) user.locationScope = body.locationScope;
    if (body.status !== undefined) user.status = body.status;
    state.auditLog.unshift({
      id: crypto.randomUUID(),
      actor: "owner@kwame.gh",
      action: "UserUpdated",
      target: user.email,
      reason: body.status === "Inactive" ? "Deactivated" : "Scope change",
      occurredAt: new Date().toISOString(),
    });
    return new HttpResponse(null, { status: 204 });
  }),
  http.put("*/api/v1/users/:userId/pin", async ({ params, request }) => {
    const body = (await request.json()) as { pin?: string };
    if (!body.pin || body.pin.length < 4) {
      return HttpResponse.json({ title: "PIN required" }, { status: 400 });
    }
    state.auditLog.unshift({
      id: crypto.randomUUID(),
      actor: "owner@kwame.gh",
      action: "RegisterPinSet",
      target: String(params["userId"]),
      reason: null,
      occurredAt: new Date().toISOString(),
    });
    return new HttpResponse(null, { status: 204 });
  }),
  http.get("*/api/v1/audit-log", ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("pageSize") ?? "50");
    return HttpResponse.json({
      items: state.auditLog,
      page,
      pageSize,
      totalCount: state.auditLog.length,
    });
  }),
  http.post("*/api/v1/auth/2fa/enroll", () =>
    HttpResponse.json({
      sharedKey: "JBSWY3DPEHPK3PXP",
      authenticatorUri:
        "otpauth://totp/InventoryMS:owner@kwame.gh?secret=JBSWY3DPEHPK3PXP",
    }),
  ),

  http.get("*/api/v1/products/:id/batches", () =>
    HttpResponse.json([
      {
        id: "d1111111-1111-4111-8111-111111111111",
        batchNumber: "BATCH-1",
        qty: 8,
        expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
        manufacturedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        damagedQty: 1,
      },
      {
        id: "d2222222-2222-4222-8222-222222222222",
        batchNumber: "BATCH-2",
        qty: 12,
        expiresAt: new Date(Date.now() + 60 * 86_400_000).toISOString(),
        manufacturedAt: null,
        damagedQty: 0,
      },
    ]),
  ),
  http.get("*/api/v1/batches/:id/trace", ({ params }) =>
    HttpResponse.json({
      batchId: params["id"],
      batchNumber: "BATCH-1",
      productId: PRODUCT_ID,
      expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      supplier: {
        id: "44444444-4444-4444-8444-444444444401",
        name: "Tema Wholesale",
        email: "orders@tema.gh",
        phone: null,
      },
      receipts: [
        {
          id: "e1111111-1111-4111-8111-111111111111",
          receiptNumber: "GR-1",
          receivedAt: new Date().toISOString(),
          quantity: 10,
          damagedQuantity: 1,
          locationId: LOCATION_ID,
        },
      ],
      sales: [
        {
          id: SALE_ID,
          occurredAt: new Date().toISOString(),
          quantity: 2,
          cashierId: USER_ID,
          locationId: LOCATION_ID,
        },
      ],
    }),
  ),
];
