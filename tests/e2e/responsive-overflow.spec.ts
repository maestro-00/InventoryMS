import { expect, test, type Page } from "@playwright/test";

const viewports = [
  { name: "mobile-320", width: 320, height: 800 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

/** Nav labels that keep the memory-only session (no document reload). */
const criticalNav = [
  "/catalogue/products",
  "/pos",
  "/inventory",
  "/reports",
  "/dashboard",
] as const;

async function signIn(page: Page) {
  if (new URL(page.url()).pathname !== "/login") {
    await page.goto("/login", { waitUntil: "domcontentloaded" });
  }
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function navigateWithoutReload(page: Page, path: string) {
  await page.evaluate((destination) => {
    window.history.pushState(window.history.state, "", destination);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

async function assertNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      scrollWidth: Math.max(doc.scrollWidth, body.scrollWidth),
      clientWidth: doc.clientWidth,
    };
  });
  expect(
    overflow.scrollWidth,
    `horizontal overflow: scrollWidth=${String(overflow.scrollWidth)} clientWidth=${String(overflow.clientWidth)}`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

test.describe("responsive critical routes @responsive", () => {
  test.describe.configure({ timeout: 120_000 });

  for (const vp of viewports) {
    test(`no horizontal overflow at ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/login");
      await assertNoPageOverflow(page);

      await signIn(page);
      await assertNoPageOverflow(page);

      for (const path of criticalNav) {
        await navigateWithoutReload(page, path);
        await expect(page).toHaveURL(path);
        await assertNoPageOverflow(page);
      }
    });
  }

  test("no horizontal overflow at 200% zoom on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await page.evaluate(() => {
      document.documentElement.style.zoom = "2";
    });
    for (const path of criticalNav.slice(0, 3)) {
      await navigateWithoutReload(page, path);
      await expect(page).toHaveURL(path);
      await assertNoPageOverflow(page);
    }
  });
});
