import { chromium, expect, test, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tenantId = "11111111-1111-4111-8111-111111111111";
const registerId = "22222222-2222-4222-8222-222222222222";
const shiftId = "33333333-3333-4333-8333-333333333333";
const productId = "44444444-4444-4444-8444-444444444444";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function waitForBridge(page: Page) {
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__inventorymsOffline)), {
      timeout: 30_000,
    })
    .toBe(true);
}

async function prepare(
  page: Page,
  expiresAt = new Date(Date.now() + 3_600_000).toISOString(),
) {
  await page.evaluate(
    async ({
      tenantId: tid,
      registerId: rid,
      shiftId: sid,
      productId: pid,
      expiresAt: expiry,
    }) => {
      const bridge = window.__inventorymsOffline;
      if (!bridge) throw new Error("offline bridge missing");
      await bridge.prepareRegister({
        tenantId: tid,
        registerId: rid,
        shiftId: sid,
        credentialExpiresAt: expiry,
        fetchSnapshot: () =>
          Promise.resolve({
            watermark: "US13=",
            registerId: rid,
            locationId: "55555555-5555-4555-8555-555555555555",
            bundleVersion: "ux-us13.1",
            products: [
              {
                id: pid,
                name: "Sugar",
                sku: "SUG",
                barcode: "6001",
                sellingPrice: 10,
                taxTreatmentId: null,
                allowFractional: false,
                trackingMode: "Simple",
                allowsDiscount: true,
                version: "1",
              },
            ],
            taxTreatments: [],
            stock: [
              {
                productId: pid,
                variantId: null,
                batchId: null,
                qtyOnHand: 20,
                qtyInTransit: 0,
                qtyQuarantine: 0,
                version: "1",
              },
            ],
            favourites: { registerId: rid, layoutJson: "{}", version: "1" },
            receiptTemplate: { templateJson: "{}", version: "1" },
            deleted: [],
          }),
      });
    },
    { tenantId, registerId, shiftId, productId, expiresAt },
  );
}

async function saveSale(page: Page) {
  return page.evaluate(
    async ({ tenantId: tid, registerId: rid, shiftId: sid, productId: pid }) => {
      const bridge = window.__inventorymsOffline;
      if (!bridge) throw new Error("offline bridge missing");
      return bridge.completeOfflineSale({
        tenantId: tid,
        registerId: rid,
        shiftId: sid,
        cart: {
          lines: [
            {
              productId: pid,
              qty: "1",
              unitPrice: "10.00",
              taxComponentsJson: "[]",
              taxAmount: "0",
              lineTotal: "10.00",
              name: "Sugar",
            },
          ],
          payments: [{ tender: "Cash", amount: "10.00" }],
          subtotal: "10.00",
          discountTotal: "0",
          taxTotal: "0",
          grandTotal: "10.00",
        },
      });
    },
    { tenantId, registerId, shiftId, productId },
  );
}

test.describe("@us13 offline recovery", () => {
  test("preserves the original sale through lock, reload, rejection, and recovery", async ({
    page,
  }) => {
    await signIn(page);
    await waitForBridge(page);
    await prepare(page);
    const saved = await saveSale(page);

    await page.evaluate(
      async ({ tenantId: tid, registerId: rid }) => {
        const bridge = window.__inventorymsOffline;
        if (!bridge) throw new Error("offline bridge missing");
        await bridge.lockRegisterPartitionMeta(tid, rid);
      },
      { tenantId, registerId },
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await waitForBridge(page);

    const locked = await page.evaluate(
      async ({ tenantId: tid, registerId: rid, clientSaleId }) => {
        const bridge = window.__inventorymsOffline;
        if (!bridge) throw new Error("offline bridge missing");
        const db = bridge.openRegisterDatabase(tid, rid);
        try {
          const [meta, sale] = await Promise.all([
            db.meta.get(`${tid}:${rid}`),
            db.offlineSales.get(clientSaleId),
          ]);
          return { locked: meta?.locked, sale };
        } finally {
          db.close();
        }
      },
      { tenantId, registerId, clientSaleId: saved.clientSaleId },
    );
    expect(locked.locked).toBe(true);
    expect(locked.sale?.clientSaleId).toBe(saved.clientSaleId);
    expect(locked.sale?.status).toBe("pending");
    const payloadJson = locked.sale?.payloadJson;

    await prepare(page);
    await page.evaluate(
      async ({ tenantId: tid, registerId: rid, clientSaleId }) => {
        const bridge = window.__inventorymsOffline;
        if (!bridge) throw new Error("offline bridge missing");
        await bridge.applySyncResult({
          tenantId: tid,
          registerId: rid,
          clientSaleId,
          result: { clientSaleId, status: "rejected", error: "Product data changed" },
        });
      },
      { tenantId, registerId, clientSaleId: saved.clientSaleId },
    );

    const rejected = await page.evaluate(
      async ({ tenantId: tid, registerId: rid, clientSaleId }) => {
        const bridge = window.__inventorymsOffline;
        if (!bridge) throw new Error("offline bridge missing");
        const db = bridge.openRegisterDatabase(tid, rid);
        try {
          return await db.offlineSales.get(clientSaleId);
        } finally {
          db.close();
        }
      },
      { tenantId, registerId, clientSaleId: saved.clientSaleId },
    );
    expect(rejected?.status).toBe("rejected");
    expect(rejected?.clientSaleId).toBe(saved.clientSaleId);
    expect(rejected?.payloadJson).toBe(payloadJson);
  });

  test("expired authorization prevents another device-saved sale", async ({ page }) => {
    await signIn(page);
    await waitForBridge(page);
    await prepare(page, new Date(Date.now() - 1_000).toISOString());

    const error = await saveSale(page).then(
      () => "unexpected success",
      (reason: unknown) => String(reason),
    );
    expect(error).toMatch(/readiness deadline has passed/i);
  });

  test("storage pressure fails atomically without a queued sale or provisional receipt", async ({
    page,
  }) => {
    await signIn(page);
    await waitForBridge(page);
    await prepare(page);
    await page.evaluate(() => {
      const transactionKey: PropertyKey = "transaction";
      const originalTransaction = Reflect.get(
        IDBDatabase.prototype,
        transactionKey,
      ) as typeof IDBDatabase.prototype.transaction;
      Object.defineProperty(IDBDatabase.prototype, "transaction", {
        configurable: true,
        value: function (
          this: IDBDatabase,
          stores: string | string[],
          mode?: IDBTransactionMode,
          options?: IDBTransactionOptions,
        ) {
          if (mode === "readwrite")
            throw new DOMException("Quota exceeded", "QuotaExceededError");
          return Reflect.apply(originalTransaction, this, [stores, mode, options]);
        },
      });
    });
    const error = await saveSale(page).then(
      () => "unexpected success",
      (reason: unknown) => String(reason),
    );
    // Browser engines may serialize an IndexedDB exception using an internal
    // short name. The durable contract is failure plus no persisted sale/receipt.
    expect(error).not.toBe("unexpected success");
    const counts = await page.evaluate(
      ({ tenantId: tid, registerId: rid }) => {
        const bridge = window.__inventorymsOffline;
        if (!bridge) throw new Error("offline bridge missing");
        const db = bridge.openRegisterDatabase(tid, rid);
        return db
          .transaction("r", db.offlineSales, db.provisionalReceipts, async () => ({
            sales: await db.offlineSales.count(),
            receipts: await db.provisionalReceipts.count(),
          }))
          .finally(() => {
            db.close();
          });
      },
      { tenantId, registerId },
    );
    expect(counts).toEqual({ sales: 0, receipts: 0 });
  });

  test("keeps the pending sale after closing and reopening a persistent browser profile", async ({
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "Persistent browser profile restart is exercised in Chromium.",
    );
    const userDataDir = await mkdtemp(join(tmpdir(), "inventoryms-us13-restart-"));
    const origin = `http://127.0.0.1:${process.env.INVENTORYMS_E2E_PORT ?? "5173"}`;
    let context = await chromium.launchPersistentContext(userDataDir, {
      headless: true,
    });
    try {
      let persistentPage = context.pages()[0] ?? (await context.newPage());
      await persistentPage.goto(origin);
      await signIn(persistentPage);
      await waitForBridge(persistentPage);
      await prepare(persistentPage);
      const saved = await saveSale(persistentPage);
      const originalPayload = await persistentPage.evaluate(
        async ({ tenantId: tid, registerId: rid, clientSaleId }) => {
          const bridge = window.__inventorymsOffline;
          if (!bridge) throw new Error("offline bridge missing");
          const db = bridge.openRegisterDatabase(tid, rid);
          try {
            return (await db.offlineSales.get(clientSaleId))?.payloadJson;
          } finally {
            db.close();
          }
        },
        { tenantId, registerId, clientSaleId: saved.clientSaleId },
      );
      await context.close();

      context = await chromium.launchPersistentContext(userDataDir, { headless: true });
      persistentPage = context.pages()[0] ?? (await context.newPage());
      await persistentPage.goto(`${origin}/login`);
      await waitForBridge(persistentPage);
      const persisted = await persistentPage.evaluate(
        async ({ tenantId: tid, registerId: rid, clientSaleId }) => {
          const bridge = window.__inventorymsOffline;
          if (!bridge) throw new Error("offline bridge missing");
          const db = bridge.openRegisterDatabase(tid, rid);
          try {
            const [meta, sale] = await Promise.all([
              db.meta.get(`${tid}:${rid}`),
              db.offlineSales.get(clientSaleId),
            ]);
            return {
              prepared: Boolean(meta?.bundleVersion),
              status: sale?.status,
              clientSaleId: sale?.clientSaleId,
              payloadJson: sale?.payloadJson,
            };
          } finally {
            db.close();
          }
        },
        { tenantId, registerId, clientSaleId: saved.clientSaleId },
      );
      expect(persisted).toEqual({
        prepared: true,
        status: "pending",
        clientSaleId: saved.clientSaleId,
        payloadJson: originalPayload,
      });
    } finally {
      await context.close();
      await rm(userDataDir, { recursive: true, force: true });
    }
  });

  test("clears the signed-in tab's session draft when another real tab broadcasts sign-out", async ({
    page,
    context,
  }) => {
    await signIn(page);
    const userId = "11111111-1111-4111-8111-111111111111";
    const tenantIdForDraft = "22222222-2222-4222-8222-222222222222";
    const locationId = "33333333-3333-4333-8333-333333333333";
    const recordId = "offline-review-draft";
    const key = `inventoryms.form-draft.v1:${userId}:${tenantIdForDraft}:${locationId}:stockAdjustment:${recordId}:${locationId}`;
    await page.evaluate(
      ({ key, userId, tenantId, locationId, recordId }) => {
        sessionStorage.setItem(
          key,
          JSON.stringify({
            schemaVersion: 1,
            scope: { userId, tenantId, locationId },
            identity: { formKind: "stockAdjustment", recordId, locationId },
            savedAt: new Date().toISOString(),
            values: { quantity: "3", reason: "count review" },
          }),
        );
      },
      { key, userId, tenantId: tenantIdForDraft, locationId, recordId },
    );

    const otherTab = await context.newPage();
    await otherTab.goto("/login");
    await otherTab.evaluate(() => {
      const key = "inventoryx.session-invalidation.v1";
      localStorage.setItem(key, JSON.stringify({ type: "sign-out", at: Date.now() }));
      localStorage.removeItem(key);
    });
    await expect
      .poll(() => page.evaluate((draftKey) => sessionStorage.getItem(draftKey), key))
      .toBeNull();
    await expect(page).toHaveURL(/login/);
  });
});
