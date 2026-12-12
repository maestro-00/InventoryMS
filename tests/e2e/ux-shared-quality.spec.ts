import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

test("100,000-line count pages through the server scope and submits the whole count", async ({
  page,
}) => {
  await signIn(page);
  const seeded = await page.evaluate(async () => {
    const base = await fetch("/__test__/us8/seed", { method: "POST" });
    const stress = await fetch("/__test__/us8/seed-large-count", { method: "POST" });
    return base.ok && stress.ok;
  });
  expect(seeded).toBe(true);
  await navigateApp(page, "Inventory");
  await page.getByRole("link", { name: /Counts Count stock/ }).click();
  await page.getByRole("link", { name: /reopen full count/i }).click();

  await expect(page.getByText("Page 1 of 2000")).toBeVisible();
  await expect(
    page.getByRole("textbox", {
      name: "Counted quantity for Stress product 1",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", {
      name: "Counted quantity for Stress product 51",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /next lines/i }).click();
  await expect(page.getByText("Page 2 of 2000")).toBeVisible();
  await expect(
    page.getByRole("textbox", {
      name: "Counted quantity for Stress product 51",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", {
      name: "Counted quantity for Stress product 1",
      exact: true,
    }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: /submit count/i }).click();
  await expect(
    page.getByText("Full count · AwaitingApproval", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText("0 of 100000 lines counted");
  await expect(page.getByRole("button", { name: /approve count/i })).toBeVisible();
});

test("100,000-product catalogue pages and searches beyond its first 200 records", async ({
  page,
}) => {
  await signIn(page);
  const seeded = await page.evaluate(async () => {
    const response = await fetch("/__test__/ux/seed-large-catalog", { method: "POST" });
    return response.ok;
  });
  expect(seeded).toBe(true);

  try {
    await navigateApp(page, "Products");
    await expect(page.getByText("Page 1 of 2000")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Stress product 1 details" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Stress product 51 details" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("Page 2 of 2000")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Stress product 51 details" }),
    ).toBeVisible();
    await page
      .getByRole("searchbox", { name: "Search products" })
      .fill("STRESS-100000");
    await expect(
      page.getByRole("link", { name: "Stress product 100000 details" }),
    ).toBeVisible();
    await expect(page.getByText("Page 1 of 1")).toBeVisible();
  } finally {
    await page.evaluate(async () =>
      fetch("/__test__/ux/reset-large-catalog", { method: "POST" }),
    );
  }
});
