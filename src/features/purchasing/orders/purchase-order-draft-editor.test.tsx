import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../../shared/test/msw/server";
import { renderWithProviders } from "../../../shared/test/render";
import { selectRadixOption } from "../../../shared/test/select-radix";
import { sessionManager } from "../../../shared/auth/session-manager";
import { ownerSession } from "../../../../tests/fixtures/provider/session";
import { PurchaseOrderDraftEditor } from "./purchase-order-draft-editor";
import type { PurchaseOrderRecord } from "../api/purchasing-api";

const ORDER_ID = "55555555-5555-4555-8555-555555555555";
const SUPPLIER_ID = "44444444-4444-4444-8444-444444444401";
const LOCATION_ID = "33333333-3333-4333-8333-333333333333";
const PRODUCT_ID = "88888888-8888-4888-8888-888888888888";
const SECOND_PRODUCT_ID = "99999999-9999-4999-8999-999999999999";

const order: PurchaseOrderRecord = {
  id: ORDER_ID,
  supplierId: SUPPLIER_ID,
  deliverToLocationId: LOCATION_ID,
  status: "Draft",
  etag: '"order-version-1"',
  origin: "Manual",
  originReferenceId: null,
  requiredBy: null,
  notes: null,
  total: "12.00",
  lines: [
    {
      id: "66666666-6666-4666-8666-666666666666",
      productId: PRODUCT_ID,
      variantId: null,
      description: "Sugar 1kg",
      orderedQty: "2",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "6.00",
    },
  ],
};

afterEach(() => {
  sessionManager.signOut();
});

describe("purchase order draft editor", () => {
  it("edits line items and saves the reviewed total against the current version", async () => {
    const user = userEvent.setup();
    let savedBody: unknown;
    server.use(
      http.patch(`*/api/v1/purchase-orders/${ORDER_ID}`, async ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"order-version-1"');
        savedBody = await request.json();
        return HttpResponse.json(order);
      }),
    );
    sessionManager.setSession({
      ...ownerSession,
      locationScope: [...ownerSession.locationScope],
      accessToken: "access",
      refreshToken: "refresh",
    });
    const onSaved = vi.fn();
    renderWithProviders(
      <PurchaseOrderDraftEditor
        order={order}
        suppliers={[{ id: SUPPLIER_ID, name: "Tema Wholesale" }]}
        locations={[{ id: LOCATION_ID, name: "Main Shop" }]}
        products={[
          { id: PRODUCT_ID, name: "Sugar 1kg" },
          { id: SECOND_PRODUCT_ID, name: "Rice 1kg" },
        ]}
        onSaved={onSaved}
      />,
    );

    await user.click(screen.getByRole("button", { name: /add draft line/i }));
    await selectRadixOption(
      user,
      screen.getByLabelText(/draft product line 2/i),
      SECOND_PRODUCT_ID,
    );
    await user.clear(screen.getByLabelText(/draft quantity line 2/i));
    await user.type(screen.getByLabelText(/draft quantity line 2/i), "3");
    await user.clear(screen.getByLabelText(/draft unit cost line 2/i));
    await user.type(screen.getByLabelText(/draft unit cost line 2/i), "4.50");
    await user.type(screen.getByLabelText(/draft order notes/i), "Deliver before noon");
    expect(screen.getByText(/estimated order total: 25\.50/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save draft order/i }));
    await waitFor(() => {
      expect(savedBody).toMatchObject({
        supplierId: SUPPLIER_ID,
        deliverToLocationId: LOCATION_ID,
        notes: "Deliver before noon",
        lines: [
          { productId: PRODUCT_ID, orderedQty: 2, unitCost: 6 },
          {
            productId: SECOND_PRODUCT_ID,
            description: "Rice 1kg",
            orderedQty: 3,
            unitCost: 4.5,
          },
        ],
      });
      expect(onSaved).toHaveBeenCalledOnce();
    });
  });
});
