import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { navigateApp } from "./helpers/navigate";

async function signInOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

test("@critical owner uses one plan and cycle review action before paying or scheduling", async ({
  page,
}) => {
  await signInOwner(page);
  await navigateApp(page, "Billing");
  await expect(
    page.getByRole("heading", { name: "Billing and data control" }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Review plans/ }).click();
  await expect(page.getByRole("button", { name: "Review plan change" })).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: /preview upgrade|preview scheduled change|preview cycle switch/i,
    }),
  ).toHaveCount(0);

  const screenshots = resolve(
    process.cwd(),
    "../specs/002-improve-saas-ux/validation/us2",
  );
  await mkdir(screenshots, { recursive: true });
  for (const viewport of [
    { name: "mobile", width: 320, height: 800 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
      `Billing at ${viewport.name} has no horizontal overflow`,
    ).toBe(true);
    await page.screenshot({
      path: resolve(screenshots, `billing-${viewport.name}.png`),
      fullPage: true,
    });
  }
});
