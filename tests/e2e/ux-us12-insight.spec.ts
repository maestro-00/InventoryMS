import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

test("report chart and accessible table render without duplicate React keys", async ({
  page,
}) => {
  const duplicateKeyErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("same key")) {
      duplicateKeyErrors.push(message.text());
    }
  });

  await signIn(page);
  await navigateApp(page, "Reports");
  await expect(
    page.getByRole("img", { name: "Sales trend bar chart", exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("table", { name: "Accessible chart equivalent" }),
  ).toBeVisible();
  expect(duplicateKeyErrors).toEqual([]);
});

test("report schedules can be reviewed, edited, disabled, and show their next run", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await navigateApp(page, "Reports");
  await page.getByLabel(/recipients/i).fill("manager@example.gh");
  await page.getByLabel(/time zone/i).fill("Africa/Accra");
  await page.getByRole("button", { name: /create schedule/i }).click();
  await expect(page.getByText(/next run/i).first()).toBeVisible();

  const schedule = page
    .getByRole("region", { name: "Report schedules" })
    .getByRole("listitem")
    .first();
  await schedule.getByRole("button", { name: /edit schedule/i }).click();
  await expect(page.getByText(/recipients manager@example.gh/i)).toBeVisible();
  await page.getByLabel(/keep this schedule enabled/i).uncheck();
  await page.getByRole("button", { name: /save schedule/i }).click();
  await expect(schedule).toContainText(/inactive/i);
  await expect(schedule).toContainText(/africa\/accra/i);
});

test("notification routes are finite and unsupported targets show a safe fallback", async ({
  page,
}) => {
  await signIn(page);
  await navigateApp(page, "Notifications");
  const saleId = "a9999999-9999-4999-8999-999999999999";
  await expect(page.getByRole("link", { name: /open related sale/i })).toHaveAttribute(
    "href",
    `/sales/${saleId}`,
  );
  await expect(page.getByText(/original item is unavailable/i)).toBeVisible();
  await expect(page.locator('a[href^="https://example.invalid"]')).toHaveCount(0);
});
