import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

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

async function navigateToBatches(page: Page) {
  await navigate(page, "Inventory");
  await page.getByRole("link", { name: /Batches and expiry/ }).click();
}

for (const viewport of VIEWPORTS) {
  test(`@axe-advisory batches page has no critical axe violations at ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signIn(page);
    await navigateToBatches(page);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === "critical" || violation.impact === "serious",
    );
    expect(serious, JSON.stringify(serious.map((item) => item.id))).toEqual([]);
  });
}

test("batch trace controls are keyboard reachable", async ({ page }) => {
  await signIn(page);
  await navigateToBatches(page);
  await page.getByLabel(/expiry horizon days/i).focus();
  await expect(page.getByLabel(/expiry horizon days/i)).toBeFocused();
  await page.getByLabel(/trace batch/i).focus();
  await expect(page.getByLabel(/trace batch/i)).toBeFocused();
});
