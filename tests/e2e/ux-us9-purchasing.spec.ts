import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("owner@kwame.gh");
  await page.getByLabel(/password/i).fill("correct-horse-battery");
  const accessContext = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/tenant/access-context") &&
      response.status() === 200,
  );
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(/dashboard/);
  await accessContext;
}

test("a saved purchase order remains directly reopenable after refresh", async ({
  page,
}) => {
  await signIn(page);
  // The in-memory mock login returns tokens but cannot set InventoryX's refresh marker cookie.
  await page
    .context()
    .addCookies([{ name: "inventoryx_session", value: "1", url: page.url() }]);
  await page.goto(
    "/purchasing/orders/55555555-5555-4555-8555-555555555555?tab=orders&status=PartiallyReceived&supplierId=44444444-4444-4444-8444-444444444401",
  );
  await expect(
    page.getByRole("heading", { name: /purchase order 55555555/i }),
  ).toBeVisible();
  await expect(page.getByText(/outstanding/i)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /purchase order 55555555/i }),
  ).toBeVisible();
  await expect(page.getByText("Saved for refresh check")).toBeVisible();
  await page.getByRole("link", { name: "GR-E2E" }).click();
  await expect(
    page.getByRole("heading", { name: "Goods receipt GR-E2E" }),
  ).toBeVisible();
  await page.getByRole("link", { name: /open purchase order/i }).click();
  await expect(
    page.getByRole("heading", { name: /purchase order 55555555/i }),
  ).toBeVisible();
  await page.getByRole("link", { name: "SI-E2E" }).click();
  await expect(
    page.getByRole("heading", { name: "Supplier invoice SI-E2E" }),
  ).toBeVisible();
  await page.getByRole("link", { name: /open purchase order/i }).click();
  await expect(
    page.getByRole("heading", { name: /purchase order 55555555/i }),
  ).toBeVisible();
  await page.getByRole("link", { name: /back to purchasing/i }).click();
  await expect(page).toHaveURL(
    /purchasing\?tab=orders&status=PartiallyReceived&supplierId=44444444-4444-4444-8444-444444444401/,
  );
  await expect(page.getByRole("heading", { name: /^purchase orders$/i })).toBeVisible();
});
