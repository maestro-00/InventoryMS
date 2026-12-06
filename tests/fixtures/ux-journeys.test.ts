import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  completeOfflineSale,
  listPendingSales,
} from "../../src/features/offline-sync/offline-sale-repository";
import {
  openRegisterDatabase,
  replaceSnapshotAtomically,
} from "../../src/shared/db/register-database";
import {
  generateUxProducts,
  uxBillingCases,
  uxId,
  uxJourney,
  uxOfflinePreparation,
  uxRoles,
  uxSession,
} from "./ux-journeys";

describe("UX journey fixture integrity", () => {
  it("keeps plan locks, grace, read-only and terminal payment cases distinct", () => {
    const cases = uxBillingCases();
    expect(cases.normal.plan).toBe("Professional");
    expect(cases.planLocked.plan).toBe("Free");
    expect(cases.grace.status).toBe("PastDue");
    expect(cases.readOnly.canPerformPaidMutations).toBe(false);
    expect(cases.payments.map((payment) => payment.status)).toEqual([
      "pending",
      "awaiting_approval",
      "failed",
      "succeeded",
      "cancelled",
      "superseded",
    ]);
    expect(new Set(cases.payments.map((payment) => payment.intentId)).size).toBe(6);
  });
  it("covers six real roles and disjoint tenants without granting cashier profit", () => {
    expect(uxRoles).toEqual([
      "Owner",
      "Administrator",
      "Manager",
      "Cashier",
      "StockClerk",
      "ReadOnly",
    ]);
    expect(uxSession("Cashier").permissions).toEqual(["Sell", "Refund", "Discount"]);
    expect(uxSession("Manager").permissions).not.toContain("ManageUsers");
    for (const role of uxRoles) {
      const session = uxSession(role);
      expect(session.locationScope).not.toContain(uxJourney().deniedLocationId);
      expect(session.locationScope).not.toContain(uxJourney(2).locationId);
      expect(session.tenantId).not.toEqual(uxSession(role, 2).tenantId);
    }
  });

  it("can stream 100,000 unique products including a search target beyond page 200", () => {
    const seen = new Set<string>();
    let last = "";
    for (const product of generateUxProducts()) {
      seen.add(product.id);
      last = product.id;
    }
    expect(seen.size).toBe(100_000);
    expect(last).toBe(uxJourney().lastProductId);
    expect(seen.has(uxJourney().beyondFirstPageProductId)).toBe(true);
  });

  it("keeps second/third-line variant/batch identities and zero distinct from uncounted", () => {
    const journey = uxJourney();
    expect(journey.sale.lines[1]?.variantId).toBe(uxId(1, 4));
    expect(journey.sale.lines[2]?.batchId).toBe(uxId(1, 5));
    expect(journey.sale.lines[2]?.qtyReturned).toBe(1);
    expect(journey.count.lines.map((line) => line.countedQty)).toEqual([0, null, null]);
    expect(new Set(journey.sale.lines.map((line) => line.id)).size).toBe(3);
  });

  it("can atomically enqueue all 100 prepared cash sales with real local stock overlays", async () => {
    const preparation = uxOfflinePreparation(1, new Date());
    const db = openRegisterDatabase(
      preparation.meta.tenantId,
      preparation.meta.registerId,
    );
    await db.delete();
    await db.open();
    try {
      await replaceSnapshotAtomically(db, preparation);
      for (const sale of preparation.sales) await completeOfflineSale(sale);
      const sales = await listPendingSales(
        preparation.meta.tenantId,
        preparation.meta.registerId,
      );
      expect(sales).toHaveLength(100);
      expect(new Set(sales.map((sale) => sale.clientSaleId)).size).toBe(100);
      expect(await db.overlays.count()).toBe(100);
      expect(await db.provisionalReceipts.count()).toBe(100);
      expect(
        sales.every(
          (sale) => sale.status === "pending" && sale.payloadHash.length === 64,
        ),
      ).toBe(true);
    } finally {
      await db.delete();
      db.close();
    }
  });
});
