import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../shared/test/render";
import { GoodsReceiptForm } from "./receipts/goods-receipt";
import type { PurchaseOrderRecord } from "./api/purchasing-api";

const order: PurchaseOrderRecord = {
  id: "55555555-5555-4555-8555-555555555555",
  supplierId: "44444444-4444-4444-8444-444444444401",
  deliverToLocationId: "33333333-3333-4333-8333-333333333333",
  status: "Sent",
  origin: "Manual",
  originReferenceId: null,
  requiredBy: null,
  notes: null,
  total: "48.00",
  lines: [
    {
      id: "66666666-6666-4666-8666-666666666661",
      productId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      variantId: null,
      description: "Sugar 1kg",
      orderedQty: "5",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "6.00",
    },
    {
      id: "66666666-6666-4666-8666-666666666662",
      productId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      variantId: null,
      description: "Rice 5kg",
      orderedQty: "3",
      receivedQty: "0",
      damagedQty: "0",
      unitCost: "6.00",
    },
  ],
};

describe("purchasing journey continuity", () => {
  it("offers receipt quantity and damage review for every saved order line", () => {
    renderWithProviders(
      <GoodsReceiptForm order={order} locationId={order.deliverToLocationId} />,
    );

    expect(screen.getByText("Sugar 1kg")).toBeInTheDocument();
    expect(screen.getByText("Rice 5kg")).toBeInTheDocument();
    expect(screen.getAllByLabelText(/quantity received \(saleable\)/i)).toHaveLength(2);
    expect(screen.getAllByLabelText(/quantity damaged/i)).toHaveLength(2);
    expect(screen.getAllByLabelText(/batch number/i)).toHaveLength(2);
  });
});
