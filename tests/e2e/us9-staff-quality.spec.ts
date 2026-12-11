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

for (const viewport of VIEWPORTS) {
  test(`@axe-advisory staff page has no critical axe violations at ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signIn(page);
    await navigate(page, "Staff");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === "critical" || violation.impact === "serious",
    );
    expect(serious, JSON.stringify(serious.map((item) => item.id))).toEqual([]);
  });
}

test("staff invite and PIN controls are keyboard reachable", async ({ page }) => {
  await signIn(page);
  await navigate(page, "Staff");
  await page.getByLabel(/invite email/i).focus();
  await expect(page.getByLabel(/invite email/i)).toBeFocused();
  const pinForm = page.getByRole("form", { name: "Register PIN" });
  const newPin = pinForm.getByLabel("New PIN");
  await newPin.focus();
  await expect(newPin).toBeFocused();
});

test("deactivate requires confirmation", async ({ page }) => {
  await signIn(page);
  const seeded = await page.evaluate(async () => {
    const response = await fetch("/__test__/us9/seed-active-staff", { method: "POST" });
    return response.status;
  });
  expect(seeded).toBe(200);
  await navigate(page, "Staff");
  const cashier = page.getByRole("listitem").filter({ hasText: "cashier@kwame.gh" });
  await expect(cashier).toContainText(/active/i);
  await cashier.getByRole("button", { name: /^deactivate$/i }).click();

  let confirmation = page.getByRole("alertdialog", {
    name: /deactivate cashier@kwame\.gh/i,
  });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: /cancel/i }).click();
  await expect(cashier).toContainText(/active/i);

  await cashier.getByRole("button", { name: /^deactivate$/i }).click();
  confirmation = page.getByRole("alertdialog", {
    name: /deactivate cashier@kwame\.gh/i,
  });
  await confirmation.getByRole("button", { name: /^deactivate user$/i }).click();
  await expect(cashier).toContainText(/deactivated/i);
});
