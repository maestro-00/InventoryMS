/** Explicitly supported ordinary form kinds and editable fields. Never add secrets or trusted totals. */
export const FORM_DRAFT_ALLOWLISTS = {
  product: [
    "name",
    "sku",
    "barcode",
    "description",
    "categoryId",
    "unit",
    "salePrice",
    "costPrice",
    "taxRate",
    "trackInventory",
    "variantOptions",
    "batchOptions",
  ],
  category: ["name", "parentCategoryId", "description"],
  location: ["name", "address", "phone", "locationType"],
  openingStock: [
    "productId",
    "variantId",
    "batchId",
    "locationId",
    "quantity",
    "direction",
    "reason",
    "note",
  ],
  stockAdjustment: [
    "productId",
    "variantId",
    "batchId",
    "locationId",
    "quantity",
    "direction",
    "reason",
    "note",
    "baseVersion",
  ],
  internalUse: [
    "productId",
    "variantId",
    "batchId",
    "locationId",
    "quantity",
    "direction",
    "reason",
    "note",
  ],
  stockCorrection: [
    "productId",
    "variantId",
    "batchId",
    "locationId",
    "quantity",
    "direction",
    "reason",
    "note",
  ],
  countLines: ["countId", "baseVersion", "dirtyLines"],
  transferDraft: ["transferId", "fromLocationId", "toLocationId", "lines", "notes"],
  transferReceiving: ["transferId", "lines", "discrepancyNotes", "finalizeShortage"],
  supplier: ["name", "email", "phone", "address", "currency", "paymentTerms", "notes"],
  supplierProductMapping: ["supplierId", "productMappings"],
  purchaseOrder: ["purchaseOrderId", "supplierId", "locationId", "lines", "notes"],
  reorderSelection: ["locationId", "selections"],
  goodsReceipt: ["purchaseOrderId", "locationId", "lines", "notes"],
  closeRemaining: ["purchaseOrderId", "reason", "lineIds"],
  supplierInvoice: [
    "supplierId",
    "purchaseOrderId",
    "invoiceNumber",
    "invoiceDate",
    "dueDate",
    "currency",
    "lines",
    "notes",
  ],
  landedCosts: [
    "goodsReceiptId",
    "supplierInvoiceId",
    "costType",
    "amount",
    "currency",
    "notes",
  ],
  register: ["name", "locationId", "isActive", "favouritesPageId", "productIds"],
  favourites: ["pageId", "name", "productIds"],
  shiftOpening: ["registerId", "floatAmount", "note"],
  cashMovement: ["shiftId", "direction", "amount", "reason", "note"],
  shiftClosing: ["shiftId", "countedCash", "note"],
  staffInvitation: ["email", "roleId", "locationScope"],
  staffAccess: ["userId", "roleId", "locationScope", "status"],
  businessProfile: [
    "businessName",
    "businessType",
    "country",
    "currency",
    "phone",
    "address",
  ],
  businessPolicy: [
    "lowStockThreshold",
    "expiryWarningDays",
    "defaultTaxRate",
    "negativeStockPolicy",
  ],
  receiptConfiguration: [
    "headerText",
    "footerText",
    "showLogo",
    "showTaxBreakdown",
    "paperWidth",
  ],
  reportSchedule: [
    "reportType",
    "cadence",
    "timeZoneId",
    "format",
    "recipients",
    "isEnabled",
  ],
  notificationPreferences: ["matrix"],
  afterSaleSelection: [
    "sourceSaleId",
    "selectedLines",
    "replacementProductIds",
    "reason",
  ],
  offlineResolution: [
    "rejectedSaleId",
    "resolution",
    "linkedReconciliationSaleId",
    "resolutionNote",
  ],
  stockConflictResolution: ["conflictSaleId", "reasonCode", "adjustments"],
} as const satisfies Record<string, readonly string[]>;

export type FormDraftKind = keyof typeof FORM_DRAFT_ALLOWLISTS;
export type FormDraftField<K extends FormDraftKind = FormDraftKind> =
  (typeof FORM_DRAFT_ALLOWLISTS)[K][number];
export type FormDraftValues = Record<string, unknown>;

const forbiddenNestedKey =
  /password|pin|otp|two.?factor|secret|token|authorization|approval|grant|review|computed|total|uploaded|file|cart|offline|credential/i;

function sanitizeNested(value: unknown, depth: number): unknown {
  if (depth > 5) return undefined;
  if (value === null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (typeof value === "string") return value.slice(0, 4000);
  if (Array.isArray(value)) {
    return value
      .slice(0, 200)
      .map((item) => sanitizeNested(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value !== "object") return undefined;
  const clean: FormDraftValues = {};
  for (const [key, item] of Object.entries(value)) {
    if (forbiddenNestedKey.test(key)) continue;
    const safe = sanitizeNested(item, depth + 1);
    if (safe !== undefined) clean[key] = safe;
  }
  return clean;
}

export function sanitizeFormDraft<K extends FormDraftKind>(
  formKind: K,
  values: unknown,
): Partial<Record<FormDraftField<K>, unknown>> {
  if (typeof values !== "object" || values === null || Array.isArray(values)) return {};
  const source = values as FormDraftValues;
  const clean: Partial<Record<FormDraftField<K>, unknown>> = {};
  for (const field of FORM_DRAFT_ALLOWLISTS[formKind]) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const safe = sanitizeNested(source[field], 0);
    if (safe !== undefined) clean[field as FormDraftField<K>] = safe;
  }
  return clean;
}
