import { z } from "zod";

export interface BillingRecoveryScope {
  tenantId: string;
  userId: string;
}

export type BillingRecoveryStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

function encodedScope(scope: BillingRecoveryScope): string {
  return `${encodeURIComponent(scope.tenantId)}:${encodeURIComponent(scope.userId)}`;
}

export function billingRecoveryStorageKey(scope: BillingRecoveryScope): string {
  return `billing-recovery:v1:${encodedScope(scope)}`;
}

export function billingPaymentIntentStorageKey(scope: BillingRecoveryScope): string {
  return `billing-payment-intent:v1:${encodedScope(scope)}`;
}

const legacyRecoverySchema = z.object({
  key: z.uuid(),
  methodKind: z.enum(["card", "mobile_money"]),
  provider: z.enum(["mtn", "telecel", "airteltigo"]).optional(),
  expectedTotalAmount: z.number().nonnegative().optional(),
  expectedCurrency: z.literal("GHS").optional(),
  intentId: z.uuid().optional(),
  status: z.string().max(40).optional(),
  authorizationUrl: z.string().max(2048).optional(),
});

function legacyRecoveryKey(scope: BillingRecoveryScope): string {
  return `billing-recovery:${scope.tenantId}`;
}

/** Copies only safe, current-schema fields into actor-scoped storage; legacy entries remain until reconciliation. */
export function migrateLegacyBillingRecovery(
  scope: BillingRecoveryScope,
  storage: BillingRecoveryStorage = window.sessionStorage,
): { intentId: string | null; recoveryMigrated: boolean; unresolvedLegacy: boolean } {
  let unresolvedLegacy = false;
  try {
    const intentKey = billingPaymentIntentStorageKey(scope);
    let intentId = storage.getItem(intentKey);
    if (!intentId || !z.uuid().safeParse(intentId).success) {
      const legacyIntent = storage.getItem("billing-payment-intent");
      intentId =
        legacyIntent && z.uuid().safeParse(legacyIntent).success ? legacyIntent : null;
      if (!intentId) {
        const legacy = JSON.parse(
          storage.getItem(legacyRecoveryKey(scope)) ?? "null",
        ) as unknown;
        const parsed = legacyRecoverySchema.safeParse(legacy);
        if (parsed.success) {
          intentId = parsed.data.intentId ?? null;
          unresolvedLegacy = !intentId;
        }
      }
      if (intentId) storage.setItem(intentKey, intentId);
    }

    const recoveryKey = billingRecoveryStorageKey(scope);
    let recoveryMigrated = false;
    if (!storage.getItem(recoveryKey)) {
      const legacy = JSON.parse(
        storage.getItem(legacyRecoveryKey(scope)) ?? "null",
      ) as unknown;
      const parsed = legacyRecoverySchema.safeParse(legacy);
      if (parsed.success && parsed.data.intentId && parsed.data.intentId === intentId) {
        storage.setItem(recoveryKey, JSON.stringify(parsed.data));
        recoveryMigrated = true;
      }
    }
    return { intentId, recoveryMigrated, unresolvedLegacy };
  } catch {
    return { intentId: null, recoveryMigrated: false, unresolvedLegacy };
  }
}

/** Removes old pointers only after the authoritative payment status is terminal. */
export function clearReconciledLegacyBillingRecovery(
  scope: BillingRecoveryScope,
  intentId: string,
  storage: BillingRecoveryStorage = window.sessionStorage,
): void {
  try {
    if (storage.getItem("billing-payment-intent") === intentId)
      storage.removeItem("billing-payment-intent");
    const key = legacyRecoveryKey(scope);
    const parsed = legacyRecoverySchema.safeParse(
      JSON.parse(storage.getItem(key) ?? "null"),
    );
    if (parsed.success && parsed.data.intentId === intentId) storage.removeItem(key);
  } catch {
    // Terminal server reconciliation remains authoritative when storage cleanup is unavailable.
  }
}

export function clearBillingRecoveryForIdentity(
  scope: BillingRecoveryScope,
  storage: BillingRecoveryStorage = window.sessionStorage,
): void {
  try {
    storage.removeItem(billingRecoveryStorageKey(scope));
    storage.removeItem(billingPaymentIntentStorageKey(scope));
    storage.removeItem(legacyRecoveryKey(scope));
    // Remove prior unscoped references during identity teardown.
    storage.removeItem("billing-payment-intent");
  } catch {
    // Session teardown must continue even when browser storage is unavailable.
  }
}
