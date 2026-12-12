import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

async function signInOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

test("@critical owner can inspect recovery guidance while preserving the active payment method", async ({
  page,
}) => {
  await signInOwner(page);
  await navigateApp(page, "Billing");
  await page.getByRole("link", { name: "Payment methods", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Billing and data control" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Payment method replacement" }),
  ).toBeVisible();
  await expect(page.getByText(/current method:/i)).toBeVisible();
  await expect(page.getByText(/verification charge:/i)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /verify replacement method/i }),
  ).toBeVisible();
});
