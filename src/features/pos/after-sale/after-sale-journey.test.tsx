import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../shared/test/render";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import * as us2 from "../../../../tests/fixtures/provider/us2";
import { saleSchema } from "../sales/api/sales-api";
import { AfterSalePanel } from "./after-sale-panel";
import { SessionDraftStore } from "../../../shared/forms/session-draft-store";

beforeEach(() => {
  sessionStorage.clear();
});

describe("selected-line after-sale journey", () => {
  it("lets staff select the affected second sale line before choosing quantity", async () => {
    const user = userEvent.setup();
    const secondLine = {
      ...us1.completedSale.lines[0],
      id: "55555555-5555-4555-8555-555555555551",
      productId: us2.OIL_ID,
      productName: "Cooking oil 1L",
      qty: "3",
      qtyReturned: "1",
      unitPrice: "18",
      lineTotal: "54",
    };
    const sale = saleSchema.parse({
      ...us1.completedSale,
      lines: [us1.completedSale.lines[0], secondLine],
    });

    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[]}
        initialSale={sale}
      />,
    );

    await user.click(
      screen.getByRole("checkbox", { name: /select cooking oil 1l for return/i }),
    );
    expect(screen.getByLabelText(/return quantity for cooking oil 1l/i)).toHaveValue(
      "1",
    );
    expect(screen.getByText(/2 eligible/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /review return for cooking oil 1l/i }),
    ).toBeInTheDocument();
  });

  it("does not offer a return for a line whose full quantity was already returned", () => {
    const returnedLine = {
      ...us1.completedSale.lines[0],
      qty: "1",
      qtyReturned: "1",
    };
    const sale = saleSchema.parse({ ...us1.completedSale, lines: [returnedLine] });

    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[]}
        initialSale={sale}
      />,
    );

    expect(
      screen.getByText(/this sale has no eligible lines for return/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /confirm return/i }),
    ).not.toBeInTheDocument();
  });

  it("restores only an eligible selected line and quantity for the same sale and location scope", async () => {
    const secondLine = {
      ...us1.completedSale.lines[0],
      id: "55555555-5555-4555-8555-555555555551",
      productId: us2.OIL_ID,
      productName: "Cooking oil 1L",
      qty: "3",
      qtyReturned: "1",
      unitPrice: "18",
      lineTotal: "54",
    };
    const sale = saleSchema.parse({
      ...us1.completedSale,
      lines: [us1.completedSale.lines[0], secondLine],
    });
    new SessionDraftStore(sessionStorage).save({
      scope: {
        userId: "11111111-1111-4111-8111-111111111111",
        tenantId: "22222222-2222-4222-8222-222222222222",
        locationId: sale.locationId,
      },
      identity: {
        formKind: "afterSaleSelection",
        recordId: sale.id,
        locationId: sale.locationId,
      },
      values: {
        sourceSaleId: sale.id,
        selectedLines: [
          { lineId: secondLine.id, quantity: "2", disposition: "Quarantine" },
        ],
      },
    });

    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[]}
        initialSale={sale}
      />,
    );

    const selected = await screen.findByRole("checkbox", {
      name: /select cooking oil 1l for return/i,
    });
    expect(selected).toBeChecked();
    expect(screen.getByLabelText(/return quantity for cooking oil 1l/i)).toHaveValue(
      "2",
    );
  });

  it("does not restore a saved line when the latest sale says it is no longer returnable", async () => {
    const line = { ...us1.completedSale.lines[0], qty: "1", qtyReturned: "1" };
    const sale = saleSchema.parse({ ...us1.completedSale, lines: [line] });
    new SessionDraftStore(sessionStorage).save({
      scope: {
        userId: "11111111-1111-4111-8111-111111111111",
        tenantId: "22222222-2222-4222-8222-222222222222",
        locationId: sale.locationId,
      },
      identity: {
        formKind: "afterSaleSelection",
        recordId: sale.id,
        locationId: sale.locationId,
      },
      values: {
        sourceSaleId: sale.id,
        selectedLines: [{ lineId: line.id, quantity: "1" }],
      },
    });

    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[]}
        initialSale={sale}
      />,
    );

    expect(
      await screen.findByText(/this sale has no eligible lines for return/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /confirm return/i }),
    ).not.toBeInTheDocument();
  });
});
