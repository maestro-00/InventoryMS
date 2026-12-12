import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";
import { selectFieldOption } from "./helpers/select-field";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function submitNamedButton(page: Page, name: RegExp) {
  const button = page.getByRole("button", { name });
  await expect(button).toBeVisible({ timeout: 15_000 });
  // Firefox + React remounts race Playwright's actionability "stable" click.
  await button.evaluate((el: HTMLButtonElement) => {
    el.click();
  });
}

test("@critical owner invites cashier, sets PIN, enrolls 2FA, and reviews audit", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page);
  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByRole("button", { name: /save location/i }).click();
  await navigateApp(page, "Staff");
  await expect(page.getByRole("heading", { name: /^staff$/i })).toBeVisible();

  await page.getByLabel(/invite email/i).fill("cashier@kwame.gh");
  await selectFieldOption(page, /^role$/i, { label: "Cashier · Process sales" });
  await selectFieldOption(page, /location scope/i, { label: "Main Shop" });
  await submitNamedButton(page, /review invitation/i);
  await submitNamedButton(page, /confirm and send invitation/i);
  await expect(page.getByText("Invitation created.")).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText(/cashier@kwame\.gh · Cashier · Invitation pending/i).last(),
  ).toBeVisible({ timeout: 15_000 });

  const pinForm = page.getByRole("form", { name: "Register PIN" });
  await pinForm.getByLabel("New PIN").fill("2468");
  await pinForm.getByRole("button", { name: /^set pin$/i }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^set pin$/i })
    .click();
  await expect(page.getByText(/pin updated/i)).toBeVisible({ timeout: 15_000 });

  await expect(page.getByRole("row", { name: /User Invited/i })).toBeVisible();

  await navigateApp(page, "Security");
  await submitNamedButton(page, /enroll 2fa/i);
  await expect(page.getByText(/2fa enrollment started/i)).toBeVisible({
    timeout: 15_000,
  });
});
