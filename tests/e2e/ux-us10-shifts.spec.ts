import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  const accessContext = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/tenant/access-context") &&
      response.status() === 200,
  );
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
  await accessContext;
  await page
    .context()
    .addCookies([{ name: "inventoryx_session", value: "1", url: page.url() }]);
}

test("till opening, cash reconciliation and close show review context", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page);

  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByRole("button", { name: /save location/i }).click();
  await expect(page.getByRole("button", { name: /select main shop/i })).toBeVisible();

  await navigateApp(page, "Tills and shifts");
  await expect(page.getByRole("heading", { name: /tills and shifts/i })).toBeVisible();
  await page.getByRole("tab", { name: /manage tills/i }).click();
  await page.getByLabel(/register name/i).fill("Counter 1");
  await page.getByRole("button", { name: /^create register$/i }).click();

  await page.getByRole("tab", { name: /^shift$/i }).click();
  const openingFloat = page.getByLabel(/opening float/i);
  await expect(openingFloat).toBeVisible();
  await openingFloat.fill("100.00");
  await page.getByRole("button", { name: /^open shift$/i }).click();

  const cashMovement = page.getByRole("form", { name: /cash movement/i });
  await expect(cashMovement).toBeVisible();
  await page.getByLabel(/^amount/i).fill("20.00");
  await page.getByLabel(/note/i).fill("Bank deposit");
  await page.screenshot({
    path: "test-results/us10-shift-cash-review.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /record cash out/i }).click();

  await page.getByLabel(/closing counted cash/i).fill("80.00");
  await expect(page.getByRole("article", { name: /z report/i })).toContainText(
    "Expected cash",
  );
  await page.getByRole("button", { name: /close with count/i }).click();
  await page.getByRole("button", { name: "Close shift" }).click();
  await expect(page.getByRole("status")).toContainText(/shift closed/i);
  await page.screenshot({
    path: "test-results/us10-shift-closed-report.png",
    fullPage: true,
  });
});
