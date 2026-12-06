import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";
import { selectFieldOption } from "./helpers/select-field";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function seedInventoryData(page: Page) {
  const responseStatus = await page.evaluate(async () => {
    const response = await fetch("/__test__/us8/seed", { method: "POST" });
    return response.status;
  });
  expect(responseStatus).toBe(200);
}

async function openInventoryTask(page: Page, label: RegExp) {
  await navigateApp(page, "Inventory");
  await page.getByRole("link", { name: label }).click();
}

test("@critical a saved count reopens after a browser reload", async ({ page }) => {
  await signIn(page);
  await seedInventoryData(page);
  await openInventoryTask(page, /Counts Count stock/);
  await selectFieldOption(page, /count scope/i, "Full");
  await page.getByRole("button", { name: /open count/i }).click();
  const sugarCount = page.getByLabel(/counted quantity for sugar 1kg/i);
  const riceCount = page.getByLabel(/counted quantity for rice 5kg/i);
  await expect(sugarCount).toBeVisible();
  await expect(riceCount).toBeVisible();
  await sugarCount.fill("0");
  await riceCount.fill("12");
  await page.getByRole("button", { name: /save counted lines/i }).click();
  await expect(page.getByRole("button", { name: /submit count/i })).toBeVisible();
  const savedCount = page.getByRole("link", { name: /reopen full count/i });
  await expect(savedCount).toBeVisible();
  await savedCount.click();
  await expect(
    page.getByRole("heading", { name: "Stock count", exact: true }),
  ).toBeVisible();
  await page.reload();
  await signIn(page);
  await openInventoryTask(page, /Counts Count stock/);
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });
  await page.getByRole("link", { name: /reopen full count/i }).click();

  await expect(page.getByRole("button", { name: /submit count/i })).toBeVisible();
  await expect(page.getByText(/full count · open/i)).toBeVisible();
  await expect(page.getByLabel(/counted quantity for sugar 1kg/i)).toHaveValue("0");
  await expect(page.getByLabel(/counted quantity for rice 5kg/i)).toHaveValue("12");
  await page.getByRole("button", { name: /submit count/i }).click();
  await expect(page.getByLabel(/reviewer reason/i)).toBeVisible();
});

test("@critical opening stock draft restores after reload without submitting", async ({
  page,
}) => {
  await signIn(page);
  await seedInventoryData(page);
  await navigateApp(page, "Opening stock");
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });
  await selectFieldOption(page, /^product/i, { label: "Sugar 1kg" });
  await page.getByLabel(/opening quantity/i).fill("17");
  await page.reload();
  await signIn(page);
  await navigateApp(page, "Opening stock");
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });

  await expect(page.getByLabel(/opening quantity/i)).toHaveValue("17");
  await expect(
    page.getByRole("button", { name: /record opening stock/i }),
  ).toBeVisible();
});

test("@critical adjustment draft restores after reload without submitting", async ({
  page,
}) => {
  await signIn(page);
  await seedInventoryData(page);
  await openInventoryTask(page, /Adjustments Correct stock/);
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });
  await selectFieldOption(page, /^product/i, { label: "Sugar 1kg" });
  await page.getByLabel(/^quantity/i).fill("-2");
  await selectFieldOption(page, /^reason/i, { label: "Damage" });
  await page.reload();
  await signIn(page);
  await openInventoryTask(page, /Adjustments Correct stock/);
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });

  await expect(page.getByLabel(/^quantity/i)).toHaveValue("-2");
  await expect(page.getByRole("button", { name: /submit adjustment/i })).toBeVisible();
  await expect(page.getByText(/earlier stock version/i)).toHaveCount(0);
});

test("location form draft restores after reload and clears after save", async ({
  page,
}) => {
  await signIn(page);
  await seedInventoryData(page);
  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Recovery Store");
  await page.getByLabel(/^address$/i).fill("Accra North");
  await page.reload();
  await signIn(page);
  await navigateApp(page, "Locations");
  await expect(page.getByLabel(/location name/i)).toHaveValue("Recovery Store");
  await expect(page.getByLabel(/^address$/i)).toHaveValue("Accra North");
  await page.getByRole("button", { name: /save location/i }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.values(sessionStorage).some(
          (value) => typeof value === "string" && value.includes("Recovery Store"),
        ),
      ),
    )
    .toBe(false);
});

test("a stock draft with an older version is shown for review before it can be used", async ({
  page,
}) => {
  await signIn(page);
  await seedInventoryData(page);
  await openInventoryTask(page, /Adjustments Correct stock/);
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });
  await selectFieldOption(page, /^product/i, { label: "Sugar 1kg" });
  await page.getByLabel(/^quantity/i).fill("3");
  await page.evaluate(async () => {
    await fetch("/__test__/us8/bump-stock-version", { method: "POST" });
  });
  await page.reload();
  await signIn(page);
  await openInventoryTask(page, /Adjustments Correct stock/);
  await selectFieldOption(page, /^location/i, { label: "Main Shop" });
  await expect(page.getByRole("alert")).toContainText(/earlier stock version/i);
  await page.getByRole("button", { name: /review saved adjustment/i }).click();
  await expect(page.getByLabel(/^quantity/i)).toHaveValue("3");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a transfer supports a second delivery and reopens with both receipts after refresh", async ({
  page,
}) => {
  await signIn(page);
  await seedInventoryData(page);
  await openInventoryTask(page, /^Transfers Move stock between locations/);
  await selectFieldOption(page, /from location/i, { label: "Main Shop" });
  await selectFieldOption(page, /to location/i, { label: "Warehouse" });
  await selectFieldOption(page, /^Product 1/i, { label: "Sugar 1kg" });
  await page.getByLabel(/quantity to dispatch/i).fill("10");
  await page.getByRole("button", { name: /save transfer draft/i }).click();
  const saved = page.getByRole("button", { name: /open draft transfer/i }).first();
  await expect(saved).toBeVisible();
  await saved.click();
  await page.getByRole("button", { name: /dispatch transfer/i }).click();
  await expect(page.getByRole("status")).toContainText(/dispatched/i);
  await page.getByLabel(/quantity received now/i).fill("4");
  await page.getByRole("button", { name: "Save receipt", exact: true }).click();
  await expect(
    page.getByText(/4 received; 6 outstanding after this delivery/i),
  ).toBeVisible();
  await page.getByLabel(/quantity received now/i).fill("6");
  await page.getByRole("button", { name: "Save receipt", exact: true }).click();
  await expect(page.locator('span[role="status"]')).toContainText(/received/i);
  await page.reload();
  await signIn(page);
  await openInventoryTask(page, /^Transfers Move stock between locations/);
  await page.getByRole("button", { name: /open received transfer/i }).click();
  await expect(
    page.getByText(/4 received; 6 outstanding after this delivery/i),
  ).toBeVisible();
  await expect(
    page.getByText(/6 received; 0 outstanding after this delivery/i),
  ).toBeVisible();
});

test("batch, movement, alert, and reorder tasks load from the inventory task hub", async ({
  page,
}) => {
  await signIn(page);
  await seedInventoryData(page);
  await openInventoryTask(page, /Batches and expiry/);
  await expect(page.getByRole("heading", { name: "Batches" })).toBeVisible();
  await expect(page.getByRole("link", { name: /BATCH-1 expires/ })).toBeVisible();
  await openInventoryTask(page, /Movements Review stock activity/);
  await expect(page.getByRole("heading", { name: "Stock movements" })).toBeVisible();
  await openInventoryTask(page, /Alerts Review low-stock/);
  await expect(page.getByRole("heading", { name: "Stock alerts" })).toBeVisible();
  await openInventoryTask(page, /Reorder suggestions/);
  await expect(
    page.getByRole("heading", { name: "Reorder suggestions" }),
  ).toBeVisible();
  await expect(page.getByText(/Sugar 1kg/)).toBeVisible();
});

test("inventory routes reflow at target widths and count/transfer links work by keyboard", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page);
  await seedInventoryData(page);
  const destinations = [
    { name: /^Stock levels/, path: "/inventory/stock" },
    { name: /^Movements/, path: "/inventory/movements" },
    { name: /^Opening stock/, path: "/inventory/opening-stock" },
    { name: /^Adjustments/, path: "/inventory/adjustments" },
    { name: /^Transfers/, path: "/inventory/transfers" },
    { name: /^Counts/, path: "/inventory/counts" },
    { name: /^Internal use/, path: "/inventory/consumption" },
    { name: /^Batches and expiry/, path: "/inventory/batches" },
    { name: /^Alerts/, path: "/inventory/alerts" },
    { name: /^Reorder suggestions/, path: "/inventory/reorder" },
  ];

  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await navigateApp(page, "Inventory");
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
    for (const destination of destinations) {
      const link = page.getByRole("link", { name: destination.name }).first();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${destination.path}/?$`));
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      await navigateApp(page, "Inventory");
    }
    await navigateApp(page, "Locations");
    await expect(page).toHaveURL(/\/locations\/?$/);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await navigateApp(page, "Inventory");
  const countsLink = page.getByRole("link", { name: /Counts Count stock/ });
  await countsLink.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/inventory\/counts\/?$/);
  await selectFieldOption(page, /count scope/i, "Full");
  const openCount = page.getByRole("button", { name: /open count/i });
  await openCount.focus();
  await page.keyboard.press("Enter");
  await page.getByLabel(/counted quantity for sugar 1kg/i).fill("10");
  await page.getByLabel(/counted quantity for rice 5kg/i).fill("5");
  const saveCount = page.getByRole("button", { name: /save counted lines/i });
  await saveCount.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /submit count/i })).toBeVisible();
  await expect(page.getByText(/2 of 2 lines counted/i)).toBeVisible();

  await navigateApp(page, "Inventory");
  const transfersLink = page.getByRole("link", {
    name: /Transfers Move stock between locations/,
  });
  await transfersLink.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/inventory\/transfers\/?$/);
  await selectFieldOption(page, /from location/i, { label: "Main Shop" });
  await selectFieldOption(page, /to location/i, { label: "Warehouse" });
  await selectFieldOption(page, /^Product 1/i, { label: "Sugar 1kg" });
  await page.getByLabel(/quantity to dispatch/i).fill("2");
  const saveTransfer = page.getByRole("button", { name: /save transfer draft/i });
  await saveTransfer.focus();
  await page.keyboard.press("Enter");
  const openDraftTransfer = page
    .getByRole("button", { name: /open draft transfer/i })
    .first();
  await expect(openDraftTransfer).toBeVisible();
  await openDraftTransfer.focus();
  await page.keyboard.press("Enter");
  const dispatchTransfer = page.getByRole("button", { name: /dispatch transfer/i });
  await expect(dispatchTransfer).toBeVisible();
  await dispatchTransfer.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText(/dispatched/i);
});
