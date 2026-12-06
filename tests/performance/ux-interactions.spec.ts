import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "../e2e/helpers/navigate";
import { selectFieldOption } from "../e2e/helpers/select-field";

test.describe.configure({ timeout: 300_000 });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function openTill(page: Page) {
  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByRole("button", { name: /save location/i }).click();
  await navigateApp(page, "Products");
  await page.getByRole("button", { name: /add a product/i }).click();
  await page.getByLabel(/product name/i).fill("Sugar 1kg");
  await page.getByLabel(/^sku/i).fill("SUG-001");
  await page.getByLabel(/barcode/i).fill("6001234567890");
  await page.getByLabel(/selling price/i).fill("10.00");
  await page.getByLabel(/cost price/i).fill("6.00");
  await selectFieldOption(page, /tax treatment/i, "GH-STD");
  await page.getByRole("button", { name: /save product/i }).click();
  await navigateApp(page, "Sell");
  await page.getByLabel(/register name/i).fill("Counter 1");
  await page.getByRole("button", { name: /create register/i }).click();
  await page.getByLabel(/opening float/i).fill("100.00");
  await page.getByRole("button", { name: /open shift/i }).click();
  await expect(page.getByRole("combobox", { name: /search products/i })).toBeVisible();
}

async function scanBarcode(page: Page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    for (const key of "6001234567890")
      document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
}

async function scanBarcodeAndMeasureCart(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const hasCartQuantity = () =>
          document.querySelector('input[aria-label="Quantity for Sugar 1kg"]') !== null;
        const timeout = window.setTimeout(() => {
          observer.disconnect();
          reject(new Error("Scanned barcode did not render its cart quantity input."));
        }, 5_000);
        const started = performance.now();
        const observer = new MutationObserver(() => {
          if (!hasCartQuantity()) return;
          observer.disconnect();
          window.clearTimeout(timeout);
          resolve(performance.now() - started);
        });
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
        });
        for (const key of "6001234567890")
          document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
        if (hasCartQuantity()) {
          observer.disconnect();
          window.clearTimeout(timeout);
          resolve(performance.now() - started);
        }
      }),
  );
}

function percentile95(samples: number[]) {
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1] ?? 0;
}

async function applyReferenceProfile(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200_000,
    uploadThroughput: 93_750,
    connectionType: "cellular4g",
  });
  return session;
}

async function profileHotPath(
  session: Awaited<ReturnType<typeof applyReferenceProfile>>,
  label: string,
  action: () => Promise<void>,
) {
  await session.send("Profiler.enable");
  await session.send("Profiler.start");
  await action();
  const result = (await session.send("Profiler.stop")) as {
    profile: {
      nodes: Array<{
        callFrame: { functionName: string; url: string };
        hitCount?: number;
      }>;
      samples?: number[];
      timeDeltas?: number[];
    };
  };
  const frames = new Map<string, number>();
  for (const node of result.profile.nodes) {
    const key = `${node.callFrame.functionName || "<anonymous>"} @ ${node.callFrame.url}`;
    frames.set(key, (frames.get(key) ?? 0) + (node.hitCount ?? 0));
  }
  const hottest = [...frames.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 12)
    .map(([frame, samples]) => ({ frame, samples }));
  console.info(
    `UX_CPU_PROFILE ${label}`,
    JSON.stringify({
      sampleCount: result.profile.samples?.length ?? 0,
      durationMs:
        result.profile.timeDeltas?.reduce((sum, delta) => sum + delta, 0) ?? 0,
      hottest,
    }),
  );
  await session.send("Profiler.disable");
}

test("rendered barcode-to-cart stays under 200 ms after warmup", async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  page.on("response", (response) => {
    if (response.status() < 400) return;
    void response
      .text()
      .then((body) => {
        console.error(
          "UX_PERF_HTTP_ERROR",
          JSON.stringify({
            status: response.status(),
            url: response.url(),
            body: body.slice(0, 500),
          }),
        );
      })
      .catch(() => undefined);
  });
  await signIn(page);
  await openTill(page);
  const profile = await applyReferenceProfile(page);
  for (let i = 0; i < 5; i += 1) {
    await scanBarcode(page);
    await expect(page.getByLabel(/quantity for sugar 1kg/i)).toBeVisible();
    await page.getByRole("button", { name: /remove sugar 1kg/i }).click();
  }
  const samples: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    samples.push(await scanBarcodeAndMeasureCart(page));
    await page.getByRole("button", { name: /remove sugar 1kg/i }).click();
  }
  const p95 = percentile95(samples);
  console.info(
    "UX_PERF barcode-to-cart",
    JSON.stringify({
      samplesMs: samples,
      p95Ms: p95,
      warmups: 5,
      cpuSlowdown: 4,
      latencyMs: 150,
      downloadBytesPerSecond: 200_000,
      uploadBytesPerSecond: 93_750,
      browser: page.context().browser()?.version(),
    }),
  );
  await profileHotPath(profile, "barcode-to-cart", async () => {
    await scanBarcode(page);
    await expect(page.getByLabel(/quantity for sugar 1kg/i)).toBeVisible();
  });
  await page.getByRole("button", { name: /remove sugar 1kg/i }).click();
  await profile.detach();
  expect(p95).toBeLessThan(200);
});

test("rendered Products navigation stays within the 3 s route budget", async ({
  page,
}) => {
  await signIn(page);
  const profile = await applyReferenceProfile(page);
  for (let i = 0; i < 5; i += 1) {
    await navigateApp(page, "Products");
    await expect(
      page.getByRole("heading", { name: "Products", exact: true }),
    ).toBeVisible();
    await navigateApp(page, "Dashboard");
  }
  const samples: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const started = await page.evaluate(() => performance.now());
    await navigateApp(page, "Products");
    await expect(
      page.getByRole("heading", { name: "Products", exact: true }),
    ).toBeVisible();
    samples.push((await page.evaluate(() => performance.now())) - started);
    await navigateApp(page, "Dashboard");
  }
  const p95 = percentile95(samples);
  console.info(
    "UX_PERF navigation",
    JSON.stringify({
      samplesMs: samples,
      p95Ms: p95,
      warmups: 5,
      cpuSlowdown: 4,
      latencyMs: 150,
      downloadBytesPerSecond: 200_000,
      uploadBytesPerSecond: 93_750,
      browser: page.context().browser()?.version(),
    }),
  );
  expect(p95).toBeLessThan(3_000);
  await profile.detach();
});

test("100,000-product Products list results stay within the 2 s visibility budget", async ({
  page,
}) => {
  await signIn(page);
  const seeded = await page.evaluate(async () => {
    const response = await fetch("/__test__/ux/seed-large-catalog", { method: "POST" });
    return response.ok;
  });
  expect(seeded).toBe(true);
  const profile = await applyReferenceProfile(page);
  try {
    for (let i = 0; i < 5; i += 1) {
      await navigateApp(page, "Products");
      await expect(page.locator('section[aria-label="Product catalogue"]')).toBeVisible(
        { timeout: 30_000 },
      );
      await navigateApp(page, "Dashboard");
    }
    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const started = await page.evaluate(() => performance.now());
      await navigateApp(page, "Products");
      await expect(page.locator('section[aria-label="Product catalogue"]')).toBeVisible(
        { timeout: 30_000 },
      );
      await expect(
        page.getByRole("link", { name: "Stress product 1 details" }),
      ).toBeVisible();
      samples.push((await page.evaluate(() => performance.now())) - started);
      await navigateApp(page, "Dashboard");
    }
    const p95 = percentile95(samples);
    console.info(
      "UX_PERF 100k-product-list",
      JSON.stringify({
        samplesMs: samples,
        p95Ms: p95,
        warmups: 5,
        cache: "in-memory paged query; app session retained",
        dataset: 100_000,
        pageSize: 50,
        cpuSlowdown: 4,
        latencyMs: 150,
        downloadBytesPerSecond: 200_000,
        uploadBytesPerSecond: 93_750,
        browser: page.context().browser()?.version(),
      }),
    );
    await navigateApp(page, "Dashboard");
    await profileHotPath(profile, "100k-product-list", async () => {
      await navigateApp(page, "Products");
      await expect(page.locator('section[aria-label="Product catalogue"]')).toBeVisible(
        { timeout: 30_000 },
      );
      await expect(
        page.getByRole("link", { name: "Stress product 1 details" }),
      ).toBeVisible();
    });
    expect(p95).toBeLessThan(2_000);
  } finally {
    await profile.detach().catch(() => undefined);
    await page
      .evaluate(async () =>
        fetch("/__test__/ux/reset-large-catalog", { method: "POST" }),
      )
      .catch(() => undefined);
  }
});

test("rendered Reports route stays within the 3 s visibility budget", async ({
  page,
}) => {
  await signIn(page);
  const profile = await applyReferenceProfile(page);
  for (let i = 0; i < 5; i += 1) {
    await navigateApp(page, "Reports");
    await expect(
      page.getByRole("heading", { name: "Reports", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: /^report$/i })).toBeVisible();
    await navigateApp(page, "Dashboard");
  }
  const samples: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const started = await page.evaluate(() => performance.now());
    await navigateApp(page, "Reports");
    await expect(
      page.getByRole("heading", { name: "Reports", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: /^report$/i })).toBeVisible();
    samples.push((await page.evaluate(() => performance.now())) - started);
    await navigateApp(page, "Dashboard");
  }
  const p95 = percentile95(samples);
  console.info(
    "UX_PERF report",
    JSON.stringify({
      samplesMs: samples,
      p95Ms: p95,
      warmups: 5,
      cpuSlowdown: 4,
      latencyMs: 150,
      downloadBytesPerSecond: 200_000,
      uploadBytesPerSecond: 93_750,
      browser: page.context().browser()?.version(),
    }),
  );
  await profileHotPath(profile, "reports-navigation", async () => {
    await navigateApp(page, "Reports");
    await expect(
      page.getByRole("heading", { name: "Reports", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: /^report$/i })).toBeVisible();
  });
  await navigateApp(page, "Dashboard");
  expect(p95).toBeLessThan(3_000);
  await profile.detach();
});

test("100 queued offline sales restore from the IndexedDB ledger", async ({ page }) => {
  await signIn(page);
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__inventorymsOffline)))
    .toBe(true);
  const ids = {
    tenantId: "11111111-1111-4111-8111-111111111112",
    registerId: "22222222-2222-4222-8222-222222222223",
  };
  const seededCount = await page.evaluate(async ({ tenantId, registerId }) => {
    const bridge = window.__inventorymsOffline;
    if (!bridge) throw new Error("offline bridge missing");
    const db = bridge.openRegisterDatabase(tenantId, registerId);
    try {
      await db.offlineSales.clear();
      await db.offlineSales.bulkAdd(
        Array.from({ length: 100 }, (_, index) => {
          const clientSaleId = `ux-ledger-${String(index).padStart(3, "0")}`;
          return {
            clientSaleId,
            tenantId,
            registerId,
            shiftId: "33333333-3333-4333-8333-333333333334",
            status: "pending" as const,
            payloadJson: JSON.stringify({
              clientSaleId,
              lines: [{ productId: "44444444-4444-4444-8444-444444444445", qty: "1" }],
            }),
            payloadHash: "a".repeat(64),
            occurredAt: new Date(1_700_000_000_000 + index * 1_000).toISOString(),
            leaseExpiresAt: null,
            serverSaleId: null,
            rejectionReason: null,
            createdAt: new Date(1_700_000_000_000 + index * 1_000).toISOString(),
          };
        }),
      );
      return await db.offlineSales.count();
    } finally {
      db.close();
    }
  }, ids);
  expect(seededCount).toBe(100);

  const profile = await applyReferenceProfile(page);
  const result = await page.evaluate(async ({ tenantId, registerId }) => {
    const bridge = window.__inventorymsOffline;
    if (!bridge) throw new Error("offline bridge missing");
    const read = async () => {
      const started = performance.now();
      const sales = await bridge.listPendingSales(tenantId, registerId);
      return { durationMs: performance.now() - started, count: sales.length };
    };
    for (let index = 0; index < 5; index += 1) {
      const warmup = await read();
      if (warmup.count !== 100)
        throw new Error(
          `Expected 100 restored sales, received ${String(warmup.count)}`,
        );
    }
    const samples: number[] = [];
    for (let index = 0; index < 20; index += 1) {
      const sample = await read();
      if (sample.count !== 100)
        throw new Error(
          `Expected 100 restored sales, received ${String(sample.count)}`,
        );
      samples.push(sample.durationMs);
    }
    return samples;
  }, ids);
  const p95 = percentile95(result);
  console.info(
    "UX_PERF offline-ledger-restore",
    JSON.stringify({
      samplesMs: result,
      p95Ms: p95,
      warmups: 5,
      dataset: 100,
      cache:
        "IndexedDB records retained; repository/database handle reopened each read",
      cpuSlowdown: 4,
      latencyMs: 150,
      downloadBytesPerSecond: 200_000,
      uploadBytesPerSecond: 93_750,
      browser: page.context().browser()?.version(),
    }),
  );
  await profileHotPath(profile, "offline-ledger-restore", async () => {
    const restored = await page.evaluate(async ({ tenantId, registerId }) => {
      const bridge = window.__inventorymsOffline;
      if (!bridge) throw new Error("offline bridge missing");
      return (await bridge.listPendingSales(tenantId, registerId)).length;
    }, ids);
    if (restored !== 100)
      throw new Error(`Expected 100 restored sales, received ${String(restored)}`);
  });
  await profile.detach();
});

test("durable offline sale write stays under 100 ms and is present in IndexedDB", async ({
  page,
}) => {
  await signIn(page);
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__inventorymsOffline)))
    .toBe(true);
  const ids = {
    tenantId: "11111111-1111-4111-8111-111111111111",
    registerId: "22222222-2222-4222-8222-222222222222",
    shiftId: "33333333-3333-4333-8333-333333333333",
    productId: "44444444-4444-4444-8444-444444444444",
  };
  await page.evaluate(async ({ tenantId, registerId, shiftId, productId }) => {
    const bridge = window.__inventorymsOffline;
    if (!bridge) throw new Error("offline bridge missing");
    await bridge.prepareRegister({
      tenantId,
      registerId,
      shiftId,
      credentialExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      fetchSnapshot: () =>
        Promise.resolve({
          watermark: "ux-interactions-offline",
          registerId,
          locationId: "55555555-5555-4555-8555-555555555555",
          bundleVersion: "ux-interactions.1",
          products: [
            {
              id: productId,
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
              productId,
              variantId: null,
              batchId: null,
              qtyOnHand: 20,
              qtyInTransit: 0,
              qtyQuarantine: 0,
              version: "1",
            },
          ],
          favourites: { registerId, layoutJson: "{}", version: "1" },
          receiptTemplate: { templateJson: "{}", version: "1" },
          deleted: [],
        }),
    });
    void shiftId;
  }, ids);
  const profile = await applyReferenceProfile(page);
  const samples = await page.evaluate(
    async ({ tenantId, registerId, shiftId, productId }) => {
      const bridge = window.__inventorymsOffline;
      if (!bridge) throw new Error("offline bridge missing");
      const db = bridge.openRegisterDatabase(tenantId, registerId);
      try {
        const durations: number[] = [];
        for (let index = 0; index < 25; index += 1) {
          const start = performance.now();
          const sale = await bridge.completeOfflineSale({
            tenantId,
            registerId,
            shiftId,
            cart: {
              lines: [
                {
                  productId,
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
          const duration = performance.now() - start;
          const stored = await db.offlineSales.get(sale.clientSaleId);
          if (!stored || stored.status !== "pending")
            throw new Error("offline sale was not durably stored");
          if (index >= 5) durations.push(duration);
        }
        return durations;
      } finally {
        db.close();
      }
    },
    ids,
  );
  const p95 = percentile95(samples);
  console.info(
    "UX_PERF durable-offline-enqueue",
    JSON.stringify({
      samplesMs: samples,
      p95Ms: p95,
      warmups: 5,
      cpuSlowdown: 4,
      latencyMs: 150,
      downloadBytesPerSecond: 200_000,
      uploadBytesPerSecond: 93_750,
      browser: page.context().browser()?.version(),
    }),
  );
  await profileHotPath(profile, "durable-offline-enqueue", async () => {
    await page.evaluate(async ({ tenantId, registerId, shiftId, productId }) => {
      const bridge = window.__inventorymsOffline;
      if (!bridge) throw new Error("offline bridge missing");
      await bridge.completeOfflineSale({
        tenantId,
        registerId,
        shiftId,
        cart: {
          lines: [
            {
              productId,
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
    }, ids);
  });
  await profile.detach();
  expect(p95).toBeLessThan(100);
});
