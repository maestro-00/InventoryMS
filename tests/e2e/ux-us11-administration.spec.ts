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

test("staff access, business changes, receipt preview and audit context are reviewable", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);

  await navigateApp(page, "Staff");
  await expect(page.getByRole("heading", { name: "Staff", exact: true })).toBeVisible();
  await expect(
    page.getByText("Can process sales · handle refunds", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/refunds/i).first()).toBeVisible();
  await expect(page.getByRole("table", { name: /audit/i })).toBeVisible();
  await page.screenshot({ path: "test-results/us11-staff-access.png", fullPage: true });

  await navigateApp(page, "Business");
  await expect(page.getByRole("heading", { name: /business settings/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /business profile/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /stock valuation/i })).toBeVisible();
  await page.screenshot({
    path: "test-results/us11-business-settings.png",
    fullPage: true,
  });

  await navigateApp(page, "Receipts");
  await expect(page.getByRole("heading", { name: /receipt template/i })).toBeVisible();
  const footer = page.getByLabel(/footer message/i);
  await footer.fill("Keep this receipt for returns");
  await expect(page.getByRole("region", { name: /receipt preview/i })).toContainText(
    "Keep this receipt for returns",
  );
  await page.screenshot({
    path: "test-results/us11-receipt-preview.png",
    fullPage: true,
  });
});
