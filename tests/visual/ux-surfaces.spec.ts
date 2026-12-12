import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "../e2e/helpers/navigate";

const viewports = [
  { name: "mobile", width: 320, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

const routes = [
  "Dashboard",
  "Sell",
  "Sales history",
  "Notifications",
  "Locations",
  "Products",
  "Inventory",
  "Purchasing",
  "Reports",
  "Staff",
  "Business",
  "Receipts",
  "Billing",
] as const;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function expectNoHorizontalOverflow(page: Page) {
  const size = await page.evaluate(() => ({
    scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    viewport: document.documentElement.clientWidth,
  }));
  expect(
    size.scroll,
    `horizontal overflow ${String(size.scroll)}px > ${String(size.viewport)}px`,
  ).toBeLessThanOrEqual(size.viewport + 1);
}

test.describe("shared UX surfaces @responsive @visual", () => {
  test.describe.configure({ timeout: 240_000 });

  test("key route families reflow at target widths and retain accessible page landmarks", async ({
    page,
  }) => {
    await signIn(page);
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const route of routes) {
        await navigateApp(page, route);
        await expect(page.locator("#main-content")).toBeVisible();
        await expect(
          page
            .getByRole("navigation", { name: "Primary" })
            .or(page.getByRole("button", { name: /open navigation/i })),
        ).toBeVisible();
        await expectNoHorizontalOverflow(page);
      }
      if (viewport.name === "mobile" || viewport.name === "desktop") {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();
        const serious = results.violations.filter(
          (violation) =>
            violation.impact === "critical" || violation.impact === "serious",
        );
        expect(
          serious,
          `${viewport.name}: ${JSON.stringify(serious.map((violation) => violation.id))}`,
        ).toEqual([]);
      }
    }
  });

  test("changed route families honor reduced-motion preferences", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page);
    for (const route of routes) {
      await navigateApp(page, route);
      const motion = await page.locator("#main-content").evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          animationDuration: style.animationDuration,
          transitionDuration: style.transitionDuration,
          scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
        };
      });
      expect(Number.parseFloat(motion.animationDuration)).toBeCloseTo(0.00001, 8);
      expect(Number.parseFloat(motion.transitionDuration)).toBeCloseTo(0.00001, 8);
      expect(motion.scrollBehavior).toBe("auto");
    }
  });
});
