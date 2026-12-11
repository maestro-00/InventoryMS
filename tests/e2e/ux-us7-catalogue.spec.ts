import { expect, test } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";
import { selectFieldOption } from "./helpers/select-field";

test("@critical product catalogue keeps search state while opening and returning from details", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard");

  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByRole("button", { name: /save location/i }).click();
  await navigateApp(page, "Products");
  await page.getByRole("button", { name: /add a product/i }).click();
  await page.getByLabel(/product name/i).fill("Sugar 1kg");
  await page.getByLabel(/^sku/i).fill("SUG-001");
  await page.getByLabel(/selling price/i).fill("10.00");
  await page.getByLabel(/cost price/i).fill("6.00");
  await selectFieldOption(page, /^category$/i, { label: "Groceries" });
  await page.getByRole("button", { name: /save product/i }).click({ force: true });

  await navigateApp(page, "Products");
  await expect(
    page.getByRole("heading", { name: "Products", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Filter by category", { exact: true })
    .selectOption({ label: "Groceries" });
  await expect(page).toHaveURL(/categoryId=/);
  await page.getByLabel("Sort products", { exact: true }).selectOption("Price");
  await expect(page).toHaveURL(/sort=Price/);
  await page.getByRole("searchbox", { name: /search products/i }).fill("Sugar");
  await expect(page).toHaveURL(/search=Sugar/);
  await page.getByRole("link", { name: /sugar.*details/i }).click();
  await expect(page.getByRole("heading", { name: /sugar 1kg/i })).toBeVisible();
  await page.getByRole("button", { name: /edit product/i }).click();
  await expect(page.getByLabel(/product name/i)).toHaveValue("Sugar 1kg");
  await expect(page.getByRole("button", { name: /save changes/i })).toBeVisible();
  await page
    .getByRole("button", { name: /close the edit form/i })
    .click({ force: true });
  await page.getByRole("button", { name: /back to results/i }).click();
  await expect(page).toHaveURL(/search=Sugar/);
});
