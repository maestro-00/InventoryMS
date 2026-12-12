import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { navigateApp } from "./helpers/navigate";

async function signInOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard", {
    timeout: 15_000,
  });
}

test("@critical owner finds Transfers from Inventory and browser Back returns to the parent", async ({
  page,
}) => {
  await signInOwner(page);
  await navigateApp(page, "Inventory");
  await expect(page.getByRole("heading", { name: "Inventory" })).toBeVisible();
  const transfers = page.locator("main").getByRole("link", { name: /Transfers/ });
  await expect(transfers).toBeVisible();
  await transfers.click();
  await expect(
    page.getByRole("heading", { name: "Transfers", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Inventory" })).toBeVisible();
});

test("@critical owner reaches the required destinations at responsive widths", async ({
  page,
}) => {
  const screenshots = resolve(
    process.cwd(),
    "../specs/002-improve-saas-ux/validation/us1",
  );
  await mkdir(screenshots, { recursive: true });
  await signInOwner(page);

  for (const viewport of [
    { name: "mobile", width: 320, height: 800 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const destination of [
      "Transfers",
      "Tills and shifts",
      "Sales history",
      "Billing",
    ]) {
      if (destination === "Transfers") {
        await navigateApp(page, "Inventory");
        const transfers = page.locator("main").getByRole("link", { name: /Transfers/ });
        await expect(transfers).toBeVisible();
        await Promise.all([
          page.waitForURL((url) => url.pathname === "/inventory/transfers", {
            timeout: 15_000,
            waitUntil: "commit",
          }),
          transfers.click(),
        ]);
      } else {
        await navigateApp(page, destination);
      }
      const heading =
        destination === "Billing" ? "Billing and data control" : destination;
      await expect(
        page.getByRole("heading", { name: heading, exact: true }).first(),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth + 1,
        ),
        `${destination} at ${viewport.name} has no horizontal overflow`,
      ).toBe(true);
      await page.screenshot({
        path: resolve(
          screenshots,
          `${viewport.name}-${destination.toLowerCase().replaceAll(" ", "-")}.png`,
        ),
        fullPage: true,
      });
    }
  }
});
