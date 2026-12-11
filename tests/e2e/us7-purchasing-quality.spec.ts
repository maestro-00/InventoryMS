import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";
import { selectFieldOption } from "./helpers/select-field";

test.describe.configure({ timeout: 180_000 });

const VIEWPORTS = [
  { name: "mobile", width: 320, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function navigate(page: Page, label: string) {
  await navigateApp(page, label);
}

async function openPurchasing(page: Page) {
  await navigate(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByRole("button", { name: /save location/i }).click();
  await navigate(page, "Purchasing");
  await expect(page.getByRole("heading", { name: /^purchasing$/i })).toBeVisible();
}

for (const viewport of VIEWPORTS) {
  test(`@axe-advisory purchasing workspace has no critical axe violations at ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signIn(page);
    await openPurchasing(page);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === "critical" || violation.impact === "serious",
    );
    expect(serious, JSON.stringify(serious.map((item) => item.id))).toEqual([]);
  });
}

test("purchasing dense table and forms reflow without page-level horizontal scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await signIn(page);
  await openPurchasing(page);
  const overflows = await page.evaluate(
    () =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  expect(overflows).toBe(false);
});

test("keyboard can reach supplier create and open order filters without trapping focus", async ({
  page,
}) => {
  await signIn(page);
  await openPurchasing(page);
  const supplierName = page.getByLabel(/supplier name/i);
  await supplierName.focus();
  await expect(supplierName).toBeFocused();
  for (let tab = 0; tab < 6; tab += 1) await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /save supplier/i })).toBeFocused();

  const suppliersTab = page.getByRole("tab", { name: /^suppliers$/i });
  await suppliersTab.focus();
  await page.keyboard.press("ArrowRight");
  const ordersTab = page.getByRole("tab", { name: /^orders$/i });
  await expect(ordersTab).toBeFocused();
  await page.keyboard.press("Enter");
  const orderFilter = page.getByLabel(/filter status/i);
  await expect(orderFilter).toBeVisible();
  await orderFilter.focus();
  await expect(orderFilter).toBeFocused();
});

test("close-short confirmation dialog gates destructive close", async ({ page }) => {
  await signIn(page);
  await openPurchasing(page);

  await navigate(page, "Products");
  await page.getByRole("button", { name: /add a product/i }).click();
  await page.getByLabel(/product name/i).fill("Sugar 1kg");
  await page.getByLabel(/^sku/i).fill("SUG-001");
  await page.getByLabel(/barcode/i).fill("6001234567890");
  await page.getByLabel(/selling price/i).fill("10.00");
  await page.getByLabel(/cost price/i).fill("6.00");
  await selectFieldOption(page, /tax treatment/i, "GH-STD");
  await page.getByRole("button", { name: /save product/i }).click();
  await navigate(page, "Purchasing");
  await page.getByRole("tab", { name: /^orders$/i }).click();

  const orders = page.getByRole("region", { name: /purchase orders/i });
  await expect(
    orders.getByRole("combobox", { name: /^product line 1$/i }),
  ).toContainText(/sugar 1kg/i);
  await orders.getByRole("button", { name: /^create draft purchase order$/i }).click();
  await page.getByRole("button", { name: /^submit$/i }).click();
  await expect(page.getByText(/current status: sent/i)).toBeVisible();
  const closeShort = page.getByRole("form", { name: /close short/i });
  await expect(closeShort).toBeVisible();
  await page.getByLabel(/close-short reason/i).fill("Will dismiss");
  await page.getByRole("button", { name: /close short/i }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: /close this order short/i,
  });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: /cancel/i }).click();
  await expect(page.getByText(/current status: sent/i)).toBeVisible();
  await expect(closeShort).toBeVisible();
  await expect(page.getByLabel(/close-short reason/i)).toHaveValue("Will dismiss");

  await page.getByRole("button", { name: /close short/i }).click();
  const closeResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v2/purchase-orders/") &&
      response.url().endsWith("/close-short"),
  );
  await page
    .getByRole("alertdialog", { name: /close this order short/i })
    .getByRole("button", { name: /^close short$/i })
    .click();
  const closeResponse = await closeResponsePromise;
  const closeResponseBody = await closeResponse.text();
  expect(closeResponse.status(), closeResponseBody).toBe(200);
  await expect(closeShort).toBeHidden();
  await expect(page.getByText(/^Current status: ClosedShort$/i)).toBeVisible();
});
