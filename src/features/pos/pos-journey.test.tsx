import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { renderWithProviders } from "../../shared/test/render";
import { renderWithRouter } from "../../shared/test/render-router";
import { PaymentPanel } from "./checkout/payment-panel";
import {
  createCart,
  scanProduct,
  cartReducer,
  type CartProduct,
} from "./cart/cart-store";
import { PosPrerequisiteWizard } from "./pos-prerequisite-wizard";
import { uxId } from "../../../tests/fixtures/ux-journeys";
import { ReceiptView } from "./receipts/receipt-view";
import { completedSale } from "../../../tests/fixtures/provider/us1";
import { saleSchema } from "./sales/api/sales-api";

const product: CartProduct = {
  productId: uxId(1, 21),
  productName: "Coffee",
  barcode: "1234567890123",
  allowFractional: false,
  catalogUnitPrice: "20",
  status: "Active",
};

describe("focused POS journey", () => {
  it("shows ordered location, till and shift prerequisites", () => {
    renderWithRouter(
      <PosPrerequisiteWizard
        hasLocation={false}
        hasRegister={false}
        hasOpenShift={false}
      />,
    );
    const list = screen.getByRole("list");
    expect(list).toHaveTextContent(/create a location/i);
    expect(list).toHaveTextContent(/create a till/i);
    expect(list).toHaveTextContent(/open a shift with counted float/i);
  });

  it("keeps mixed tender controls opt-in while retaining the current cart", async () => {
    const user = userEvent.setup();
    const cart = cartReducer(createCart(), scanProduct(product));
    renderWithProviders(
      <PaymentPanel
        cart={cart}
        previewTotal="20"
        registerId={uxId(1, 22)}
        shiftId={uxId(1, 23)}
        tenantId={uxId(1, 1)}
        isOnline
        onCartChange={vi.fn()}
        onCompleted={vi.fn()}
        onProvisionalCompleted={vi.fn()}
      />,
    );

    expect(screen.getByText(/more payment methods/i)).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Split payment" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByText(/more payment methods/i));
    expect(screen.getByRole("region", { name: "Split payment" })).toBeInTheDocument();
    expect(screen.getByLabelText(/cash amount/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /add card tender/i }),
    ).toBeInTheDocument();
  });

  it("keeps next-sale and history actions available when receipt retrieval fails", async () => {
    const user = userEvent.setup();
    const onNewSale = vi.fn();
    const onViewHistory = vi.fn();
    server.use(
      http.get(`*/api/v1/sales/${completedSale.id}/receipt`, () =>
        HttpResponse.json(
          { title: "Receipt unavailable", status: 503 },
          { status: 503 },
        ),
      ),
    );
    renderWithProviders(
      <ReceiptView
        sale={saleSchema.parse(completedSale)}
        onNewSale={onNewSale}
        onViewHistory={onViewHistory}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /receipt could not be loaded/i,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/sale completed/i);
    await user.click(screen.getByRole("button", { name: /start a new sale/i }));
    await user.click(screen.getByRole("button", { name: /view sale history/i }));
    expect(onNewSale).toHaveBeenCalledOnce();
    expect(onViewHistory).toHaveBeenCalledOnce();
  });
});
