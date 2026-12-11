import { expect, type Page } from "@playwright/test";

/**
 * In-app navigation that never document-reloads (session is memory-only).
 * Use the rendered mobile sheet or desktop sidebar for trusted in-page navigation.
 */
export async function navigateApp(page: Page, label: string | RegExp) {
  const primary = page.getByRole("navigation", { name: "Primary" });
  const hamburger = page.getByRole("button", { name: /open navigation/i });
  // After sign-in the shell is still mounting. A synchronous isVisible() check
  // misses the desktop sidebar and then waits forever for the mobile hamburger.
  await expect(primary.or(hamburger)).toBeVisible({ timeout: 45_000 });

  const navLink = (scope: ReturnType<Page["getByRole"]>) =>
    typeof label === "string"
      ? scope.getByRole("link", { name: label, exact: true })
      : scope.getByRole("link", { name: label });
  const clickLink = async (link: ReturnType<typeof navLink>, trusted = false) => {
    const href = await link.getAttribute("href");
    if (!href) throw new Error(`Navigation link for ${String(label)} has no href`);
    const destination = new URL(href, page.url()).pathname;
    if (trusted) {
      await Promise.all([
        page.waitForURL((url) => url.pathname === destination, {
          timeout: 15_000,
          waitUntil: "commit",
        }),
        link.click({ force: true }),
      ]);
    } else {
      await link.evaluate((element: HTMLAnchorElement) => {
        window.setTimeout(() => {
          element.click();
        }, 0);
      });
      if (new URL(page.url()).pathname !== destination) {
        await page.waitForURL((url) => url.pathname === destination, {
          timeout: 15_000,
          waitUntil: "commit",
        });
      }
    }
    if (
      typeof label === "string" &&
      ["Locations", "Products", "Sell"].includes(label)
    ) {
      await expect(
        page.locator("main").getByRole("heading", { name: label, exact: true }).first(),
      ).toBeVisible({ timeout: 15_000 });
    }
  };
  if (!(await hamburger.isVisible())) {
    if (label === "Opening stock") {
      await clickLink(primary.getByRole("link", { name: "Inventory", exact: true }));
      await expect(
        page.getByRole("heading", { name: "Inventory", exact: true }),
      ).toBeVisible();
      await clickLink(page.getByRole("link", { name: /Opening stock/ }));
      await expect(
        page.getByRole("heading", { name: "Opening stock", exact: true }),
      ).toBeVisible();
      return;
    }
    await clickLink(navLink(primary));
    return;
  }

  await hamburger.evaluate((element: HTMLButtonElement) => {
    window.setTimeout(() => {
      element.click();
    }, 0);
  });
  const dialog = page.getByRole("dialog", { name: /navigation/i });
  await expect(dialog).toBeVisible();
  const link = navLink(dialog);
  if (label === "Opening stock" && !(await link.count())) {
    await clickLink(dialog.getByRole("link", { name: "Inventory", exact: true }));
    await expect(
      page.getByRole("heading", { name: "Inventory", exact: true }),
    ).toBeVisible();
    await clickLink(page.getByRole("link", { name: /Opening stock/ }));
    await expect(
      page.getByRole("heading", { name: "Opening stock", exact: true }),
    ).toBeVisible();
    return;
  }
  await clickLink(link, true);
}

function isTransientNavigationError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("NS_BINDING_ABORTED") ||
    message.includes("NS_ERROR_FAILURE") ||
    message.includes("frame was detached") ||
    message.includes("Navigation interrupted")
  );
}

/** Firefox occasionally aborts back-to-back document navigations in CI. */
export async function gotoStable(page: Page, route: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("domcontentloaded");
      return;
    } catch (error) {
      lastError = error;
      if (!isTransientNavigationError(error) || attempt === 2) {
        throw error;
      }
      await page.waitForTimeout(300 * (attempt + 1));
    }
  }
  throw lastError;
}
