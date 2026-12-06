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

async function createProduct(page: Page, name: string, sku: string, price: string) {
  await navigateApp(page, "Products");
  await page.getByRole("button", { name: /add a product/i }).click();
  await page.getByLabel(/product name/i).fill(name);
  await page.getByLabel(/^sku/i).fill(sku);
  await page.getByLabel(/selling price/i).fill(price);
  await page.getByLabel(/cost price/i).fill("6.00");
  await selectFieldOption(page, /tax treatment/i, "GH-STD");
  await page.getByRole("button", { name: /save product/i }).click();
  await expect(page.getByRole("cell", { name })).toBeVisible();
}

async function addOpeningStock(page: Page, product: string) {
  await navigateApp(page, "Inventory");
  await page.getByRole("link", { name: /opening stock/i }).click();
  await selectFieldOption(page, /location/i, { label: "Main Shop" });
  await selectFieldOption(page, /product/i, { label: product });
  await page.getByLabel(/opening quantity/i).fill("5");
  await page.getByRole("button", { name: /^record opening stock$/i }).click();
  await expect(page.getByRole("status").filter({ hasText: /applied/i })).toBeVisible();
}

test("@critical saved multi-item sale keeps the selected item through reviewed return", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await signIn(page);
  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByLabel(/address/i).fill("12 Oxford Street, Accra");
  await page.getByRole("button", { name: /save location/i }).click();
  await createProduct(page, "Sugar 1kg", "SUG-UX5", "10.00");
  await createProduct(page, "Cooking oil 1L", "OIL-UX5", "18.00");
  await addOpeningStock(page, "Sugar 1kg");
  await addOpeningStock(page, "Cooking oil 1L");

  await navigateApp(page, "Sell");
  await page.getByLabel(/register name/i).fill("Counter 1");
  await page.getByRole("button", { name: /create register/i }).click();
  await page.getByLabel(/opening float/i).fill("100.00");
  await page.getByRole("button", { name: /open shift/i }).click();
  await page.getByRole("button", { name: /add sugar 1kg/i }).click();
  await page.getByRole("button", { name: /add cooking oil 1l/i }).click();
  await page.getByLabel(/cash received/i).fill("70.00");
  await page.getByRole("button", { name: /take cash payment/i }).click();
  await expect(
    page.getByRole("heading", { name: /receipt rcp-000001/i }),
  ).toBeVisible();

  await navigateApp(page, "Sales history");
  await page.getByRole("link", { name: /view receipt and actions/i }).click();
  await expect(page.getByRole("heading", { name: /sale details/i })).toBeVisible();
  await expect(page.getByText(/sugar 1kg · 1 sold/i)).toBeVisible();
  await expect(page.getByText(/cooking oil 1l · 1 sold/i)).toBeVisible();
  await page
    .getByRole("checkbox", { name: /select cooking oil 1l for return/i })
    .check();
  await expect(
    page.getByRole("button", { name: /review return for cooking oil 1l/i }),
  ).toBeEnabled();
  await page.getByRole("button", { name: /review return for cooking oil 1l/i }).click();
  const review = page.getByRole("region", { name: /after-sale review/i });
  await expect(review).toContainText(/cooking oil 1l/i);
  await expect(review).toContainText(/refund: gh₵20\.70/i);
  await page.getByRole("button", { name: /confirm reviewed return/i }).click();
  await expect(page.getByText(/action recorded/i)).toBeVisible();
  await expect(
    page.getByText(/cooking oil 1l · 1 sold · 1 returned · 0 returnable/i),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
});
