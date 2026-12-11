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

async function seedLocationAndProduct(page: Page) {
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
}

test("@critical replenishment through receipt, close-short, invoice variance, and landed cost", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page);
  await seedLocationAndProduct(page);

  await navigateApp(page, "Purchasing");
  await expect(page.getByRole("heading", { name: /^purchasing$/i })).toBeVisible();

  await page.getByRole("tab", { name: /^suppliers$/i }).click();
  await page.getByLabel(/supplier name/i).fill("Accra Foods");
  await page.getByRole("button", { name: /save supplier/i }).click();
  await expect(page.getByRole("button", { name: /accra foods/i })).toBeVisible();

  await page.getByRole("tab", { name: /^orders$/i }).click();
  const orders = page.getByRole("region", { name: /purchase orders/i });
  await expect(orders.getByRole("combobox", { name: /^supplier$/i })).toContainText(
    /tema wholesale/i,
  );
  await expect(
    orders.getByRole("combobox", { name: /^product line 1$/i }),
  ).toContainText(/sugar 1kg/i);
  await orders.getByLabel(/ordered qty/i).fill("20");
  await orders.getByLabel(/unit cost/i).fill("6.00");
  const createDraft = orders.getByRole("button", {
    name: /^create draft purchase order$/i,
  });
  await expect(createDraft).toBeVisible();
  await createDraft.evaluate((el: HTMLButtonElement) => {
    el.click();
  });
  await expect(page.getByText(/current status: draft/i)).toBeVisible({
    timeout: 15_000,
  });

  await page
    .getByRole("button", { name: /^submit$/i })
    .evaluate((el: HTMLButtonElement) => {
      el.click();
    });
  await expect(page.getByText(/current status: sent/i)).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole("tab", { name: /^receive$/i }).click();
  const receipt = page.getByRole("form", { name: /goods receipt/i });
  await receipt.getByLabel(/quantity received/i).fill("10");
  await receipt.getByLabel(/quantity damaged/i).fill("1");
  await receipt.getByLabel(/batch number/i).fill("BATCH-1");
  await receipt.getByLabel(/expiry date/i).fill("2027-01-01");
  await receipt.getByRole("button", { name: /record receipt/i }).click();
  await expect(
    page.getByRole("group", { name: /review quantities that will remain unreceived/i }),
  ).toContainText(/Sugar 1kg: 9/);

  await page
    .getByLabel(/close-short reason/i)
    .fill("Supplier short-shipped remaining bags");
  await page.getByRole("button", { name: /close short/i }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^close short$/i })
    .click();
  await expect(page.getByRole("form", { name: /close short/i })).toBeHidden({
    timeout: 15_000,
  });

  await page.getByRole("tab", { name: /^costs$/i }).click();
  const invoice = page.getByRole("form", { name: /supplier invoice/i });
  await invoice.getByLabel(/invoice number/i).fill("INV-77");
  await invoice.getByLabel(/invoice unit price/i).fill("6.50");
  await invoice.getByRole("button", { name: /record invoice/i }).click();
  await expect(page.getByRole("status")).toContainText(/price difference/i);

  const landed = page.getByRole("form", { name: /landed costs/i });
  await landed.getByLabel(/total amount/i).fill("50");
  await landed.getByRole("button", { name: /^allocate$/i }).click();
  await expect(page.getByText(/new true cost 11 \(allocated 50\)/i)).toBeVisible();
});
