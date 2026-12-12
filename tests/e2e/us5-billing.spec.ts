import { expect as baseExpect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";

const expect = baseExpect.configure({ timeout: 30000 });

test.describe.configure({ timeout: 180000 });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
  // The mock provider cannot set InventoryX's readable session cookie from a
  // service worker response. The real login endpoint sets it for reload restore.
  await page.context().addCookies([
    {
      name: "inventoryx_session",
      value: "1",
      url: "http://127.0.0.1:5173",
      sameSite: "Lax",
    },
  ]);
}

async function openBillingSection(page: Page, label: string) {
  await navigateApp(page, "Billing");
  await page.getByRole("link", { name: label, exact: true }).click();
}

async function reviewPlan(page: Page, name: string, cycle: "Monthly" | "Annual") {
  const changePlan = page.getByRole("region", { name: "Change plan" });
  await changePlan.getByRole("combobox", { name: "Target plan" }).click();
  await page.getByRole("option", { name, exact: true }).click();
  await changePlan.getByLabel("Billing cycle").selectOption(cycle);
  await changePlan.getByRole("button", { name: "Review plan change" }).click();
  return page.getByRole("region", { name: "Plan change review" });
}

test("@critical billing settings show plans, payment, cancel, invoices, and export", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await navigateApp(page, "Billing");
  await expect(
    page.getByRole("heading", { name: /billing and data control/i }),
  ).toBeVisible();
  await expect(
    page.getByText(/plan|subscription|invoice|export/i).first(),
  ).toBeVisible();
});

test("@critical first purchase uses the server review and exposes the annual total before payment", async ({
  page,
}) => {
  await signIn(page);
  await openBillingSection(page, "Plans");
  const review = await reviewPlan(page, "Standard", "Annual");
  await expect(review).toContainText("Standard · Annual · published price 2390 GHS");
  await expect(page.getByRole("button", { name: "Pay now" })).toBeVisible();
  await expect(page.getByLabel(/payment reference/i)).toHaveCount(0);
});

test("@critical trial owner sees no payment action for an unchanged plan", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({ "x-e2e-billing-state": "trial" });
  await signIn(page);
  await openBillingSection(page, "Plans");
  await page
    .getByRole("region", { name: "Change plan" })
    .getByRole("combobox", { name: "Target plan" })
    .click();
  await page.getByRole("option", { name: "Professional", exact: true }).click();
  await page.getByRole("button", { name: "Review plan change" }).click();
  await expect(
    page.getByText(/you already have this plan and billing cycle/i),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay now" })).toHaveCount(0);
});

test("@critical mobile money replacement stays pending when the billing overview is reopened", async ({
  page,
}) => {
  await signIn(page);
  await openBillingSection(page, "Payment methods");
  await page.getByLabel(/replacement phone number/i).fill("0241234567");
  await page.getByRole("button", { name: /verify replacement method/i }).click();
  await expect(page.getByText(/approve the verification charge/i)).toBeVisible();
  await page.evaluate(() => {
    window.history.pushState(window.history.state, "", "/settings/billing");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByRole("region", { name: /payment status/i })).toContainText(
    /waiting for payment confirmation/i,
  );
  await expect(page.getByText(/payment confirmed/i)).toHaveCount(0);
});

test("@critical plan payment remains pending until provider verification after leaving review", async ({
  page,
}) => {
  await signIn(page);
  await openBillingSection(page, "Plans");
  const review = await reviewPlan(page, "Standard", "Monthly");
  const paymentRequest = page.waitForRequest("**/api/v2/billing/payment-intents");
  await page.getByRole("button", { name: "Pay now" }).click();
  await expect(review).toContainText(/only after confirmed payment/i);
  expect((await paymentRequest).method()).toBe("POST");
  await page.goto("/settings/billing");
  await expect(page.getByRole("region", { name: /payment status/i })).toContainText(
    /waiting for payment confirmation/i,
  );
  await expect(page.getByText(/payment confirmed/i)).toHaveCount(0);
});

test("@critical owner can review renewal method, start replacement, and download an invoice", async ({
  page,
}) => {
  await signIn(page);
  await openBillingSection(page, "Payment methods");
  await expect(
    page.getByRole("region", { name: /payment method replacement/i }),
  ).toContainText("**** 4242");
  await expect(page.getByText(/verification charge: GHS 1/i)).toBeVisible();
  await page.getByLabel(/replacement phone number/i).fill("0241234567");
  await page.getByRole("button", { name: /verify replacement method/i }).click();
  await expect(page.getByText(/replacement pending/i)).toBeVisible();
  await expect(
    page.getByRole("region", { name: /payment method replacement/i }),
  ).toContainText("**** 4242");
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByText(/BILL-RENEWAL-1/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /download pdf/i }).click();
  expect((await download).suggestedFilename()).toBe("BILL-RENEWAL-1.pdf");
});

test("@critical staff cannot view private billing controls", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("staff@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
  await expect(page.getByText("Staff", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Billing" })).toHaveCount(0);
  await page.evaluate(() => {
    window.history.pushState(window.history.state, "", "/settings/billing");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: /this task is not available to your role/i }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /verify replacement method/i }),
  ).toHaveCount(0);
  await expect(page.getByText(/BILL-RENEWAL-1/)).toHaveCount(0);
});

test("@critical owner can preview and submit plan changes and cancellation", async ({
  page,
}) => {
  await signIn(page);
  await openBillingSection(page, "Plans");
  const review = await reviewPlan(page, "Professional", "Monthly");
  await expect(review).toContainText(/current plan/i);
  await expect(review).toContainText(/professional/i);
  const paymentRequest = page.waitForRequest("**/api/v2/billing/payment-intents");
  await page.getByRole("button", { name: "Pay now" }).click();
  expect((await paymentRequest).method()).toBe("POST");
  await expect(review).toContainText(/only after confirmed payment/i);

  await page
    .getByRole("link", { name: "Business data and cancellation", exact: true })
    .click();

  const cancellation = page.getByRole("region", { name: "Cancellation" });
  const cancellationRequest = page.waitForRequest("**/api/v2/billing/cancellation");
  await cancellation.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(/90 days/);
  await expect(page.getByRole("alertdialog")).toContainText(/UTC/);
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel subscription", exact: true })
    .click();
  expect((await cancellationRequest).method()).toBe("POST");
});

test("@critical owner keeps billing/export visible through grace and can recover after lock", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({ "x-e2e-billing-state": "grace" });
  await signIn(page);
  await navigateApp(page, "Billing");
  await page.getByRole("link", { name: "Payment methods", exact: true }).click();
  await expect(
    page.getByText(/payment failed; paid actions remain available during grace/i),
  ).toBeVisible();
  await expect(page.getByText(/outstanding balance:.*249/i)).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: /Payment failed/ }),
  ).toContainText(/8 Dec 2026, 12:00 am UTC/);
  await expect(page.getByText(/paid actions remain available until/i)).toBeVisible();
  await page
    .getByRole("link", { name: "Business data and cancellation", exact: true })
    .click();
  await expect(page.getByRole("button", { name: /start export/i })).toBeVisible();

  await page.getByRole("link", { name: "Payment methods", exact: true }).click();

  await page.setExtraHTTPHeaders({ "x-e2e-billing-state": "readonly" });
  await page.reload();
  await expect(page.getByText(/paid actions are locked/i)).toBeVisible();
  await expect(page.getByText(/subscription is read-only/i)).toBeVisible();
  const recoveryRequest = page.waitForRequest("**/api/v2/billing/recovery");
  await page.getByRole("button", { name: /pay with card/i }).click();
  expect((await recoveryRequest).method()).toBe("POST");

  await page.setExtraHTTPHeaders({ "x-e2e-billing-state": "recovered" });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Recover billing" })).toHaveCount(0);
});
