import { expect, test } from "@playwright/test";

test("arbitrary external return targets are rejected after sign-in", async ({
  page,
}) => {
  await page.goto("/login?redirect=https%3A%2F%2Fevil.example%2Fsteal");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");

  const storedSecrets = await page.evaluate(() =>
    Object.values(sessionStorage).join("\n"),
  );
  expect(storedSecrets).not.toContain("correct-horse-battery");

  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(page.url()).not.toContain("evil.example");
  const persistedSecrets = await page.evaluate(() =>
    Object.values(sessionStorage).join("\n"),
  );
  expect(persistedSecrets).not.toContain("correct-horse-battery");
});

test("malformed Google callbacks remove returned token parameters", async ({
  page,
}) => {
  await page.goto(
    "/auth/google-callback?accessToken=&refreshToken=should-not-remain&redirect=https%3A%2F%2Fevil.example",
  );

  await expect(page.getByRole("alert")).toHaveText(/could not be completed/i);
  await expect(page).not.toHaveURL(/accessToken|refreshToken|evil\.example/);
  await expect(page.getByRole("link", { name: /back to sign in/i })).toHaveAttribute(
    "href",
    "/login",
  );
});

test("public pricing intent reaches registration without storing account secrets", async ({
  page,
}) => {
  await page.goto("/pricing");
  await page.getByRole("button", { name: /annual/i }).click();
  await page
    .getByRole("link", { name: /start free trial/i })
    .nth(2)
    .click();
  await expect(page).toHaveURL(/\/register/);

  const intent = new URL(page.url());
  expect(intent.searchParams.get("plan")).toBeTruthy();
  expect(intent.searchParams.get("cycle")).toBe("annual");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("Strong-Passphrase123!");
  await page.getByLabel(/business name/i).fill("Kwame Provisions");
  const values = await page.evaluate(() => Object.values(sessionStorage).join("\n"));
  expect(values).not.toContain("Strong-Passphrase123!");

  await page.getByRole("button", { name: /create business/i }).click();
  await expect(page).toHaveURL(/\/onboarding\?/);
  const onboardingIntent = new URL(page.url());
  expect(onboardingIntent.searchParams.get("plan")).toBe(
    intent.searchParams.get("plan"),
  );
  expect(onboardingIntent.searchParams.get("cycle")).toBe("annual");
  await expect(
    page.getByText(/saved for review after setup.*no payment is due now/i),
  ).toBeVisible();
});
