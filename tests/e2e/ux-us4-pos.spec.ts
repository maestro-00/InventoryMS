import { expect, test, type Page } from "@playwright/test";
import { navigateApp } from "./helpers/navigate";
import { selectFieldOption } from "./helpers/select-field";

async function signInOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard");
}

async function seedReadyPos(page: Page) {
  await navigateApp(page, "Locations");
  await page.getByLabel(/location name/i).fill("Main Shop");
  await page.getByRole("button", { name: /save location/i }).click();
  await navigateApp(page, "Products");
  await page.getByRole("button", { name: /add a product/i }).click();
  await page.getByLabel(/product name/i).fill("Sugar 1kg");
  await page.getByLabel(/^sku/i).fill("SUG-001");
  await page.getByLabel(/barcode/i).fill("6001234567890");
  await page.getByLabel(/selling price/i).fill("10.00");
  await page.getByLabel(/cost price/i).fill("6.00");
  await selectFieldOption(page, /tax treatment/i, "GH-STD");
  await page.getByRole("button", { name: /save product/i }).click();
  await navigateApp(page, "Sell");
  await page.getByLabel(/register name/i).fill("Counter 1");
  await page.getByRole("button", { name: /create register/i }).click();
  await page.getByLabel(/opening float/i).fill("100.00");
  await page.getByRole("button", { name: /open shift/i }).click();
  const registerPin = page.getByLabel(/register pin/i);
  await expect(registerPin).toBeVisible();
  await registerPin.fill("1234", { force: true });
  await page.getByRole("button", { name: /unlock till/i }).click({ force: true });
  await expect(page.getByRole("combobox", { name: /search products/i })).toBeVisible();
}

async function scanBarcode(page: Page, barcode: string) {
  await page.evaluate((value) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    for (const key of value) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  }, barcode);
}

test("@critical POS puts prerequisites and the normal cash path before mixed tender", async ({
  page,
}) => {
  await signInOwner(page);
  await navigateApp(page, "Sell");
  await expect(page.getByRole("heading", { name: "Sell", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  const prerequisites = page.getByRole("heading", { name: "Before you can sell" });
  const cash = page.getByLabel(/cash received/i);
  await expect(prerequisites.or(cash)).toBeVisible();
  if (await prerequisites.isVisible()) {
    const steps = page
      .locator("section[aria-labelledby='pos-prerequisites-heading']")
      .getByRole("listitem");
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText("Create a location");
    await expect(steps.nth(1)).toContainText("Create a till");
    await expect(steps.nth(2)).toContainText("Open a shift with counted float");
  } else {
    await expect(
      page.getByRole("button", { name: /take cash payment/i }),
    ).toBeVisible();
    await expect(page.getByText(/more payment methods/i)).toBeVisible();
    await expect(page.getByRole("region", { name: "Split payment" })).toHaveCount(0);
  }
});

test("@critical scanner adds the same barcode as one editable line and payment recording stays explicit", async ({
  page,
}) => {
  await signInOwner(page);
  await seedReadyPos(page);

  await scanBarcode(page, "6001234567890");
  await expect(page.getByLabel(/quantity for sugar 1kg/i)).toHaveValue("1");
  await scanBarcode(page, "6001234567890");
  await expect(page.getByLabel(/quantity for sugar 1kg/i)).toHaveValue("2");

  const splitPaymentOptions = page
    .locator("details")
    .filter({ hasText: /more payment methods/i });
  await splitPaymentOptions.locator("summary").click();
  await expect(splitPaymentOptions).toHaveJSProperty("open", true);
  await expect(page.getByRole("region", { name: "Split payment" })).toBeVisible();
  await expect(page.getByText(/references are recorded here/i)).toBeVisible();
  await page.getByRole("button", { name: /add card tender/i }).click();
  await page.getByLabel(/card amount/i).fill("1.00");
  await expect(page.getByLabel(/card reference/i)).toBeVisible();
});

test("camera denial explains recovery and typed unknown barcode offers a permitted resolution", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () =>
          Promise.reject(
            Object.assign(new Error("denied"), { name: "NotAllowedError" }),
          ),
      },
    });
  });
  await signInOwner(page);
  await seedReadyPos(page);
  await page.getByRole("button", { name: /scan with camera/i }).click();
  await expect(page.getByText(/camera permission was denied/i)).toBeVisible();
  await page.getByLabel(/type the barcode/i).fill("0000000000000");
  await page.getByRole("button", { name: /add typed barcode/i }).click();
  await expect(page.getByRole("region", { name: "Unknown barcode" })).toContainText(
    /create this product|ask a manager/i,
  );
});
