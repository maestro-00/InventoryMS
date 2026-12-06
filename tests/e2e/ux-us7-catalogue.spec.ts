import { expect, test } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

test("@critical product catalogue keeps search state while opening and returning from details", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);

  await navigateApp(page, "Products");
  await expect(
    page.getByRole("heading", { name: "Products", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Category", { exact: true })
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
  await page.getByRole("button", { name: /close edit form/i }).click();
  await page.getByRole("button", { name: /back to results/i }).click();
  await expect(page).toHaveURL(/search=Sugar/);
});
