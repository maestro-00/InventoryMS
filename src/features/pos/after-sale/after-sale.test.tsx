import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../../shared/test/msw/server";
import { renderWithProviders } from "../../../shared/test/render";
import { selectRadixOption } from "../../../shared/test/select-radix";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import * as us2 from "../../../../tests/fixtures/provider/us2";
import { AfterSalePanel } from "./after-sale-panel";
import {
  commitReviewedReturn,
  reviewReturn,
  type AfterSaleReviewRequest,
} from "./api/after-sale-api";
import { ReceiptDelivery } from "../receipts/receipt-delivery";
import { eligibleReturnQty } from "./eligible-return";
import { productSchema } from "../../catalogue/products/api/products-api";
import { fetchSale } from "../sales/api/sales-api";

beforeEach(() => {
  sessionStorage.clear();
});

function afterSaleHandlers() {
  const line = us1.completedSale.lines[0];
  return [
    http.get("*/api/v1/sales/lookup", () => HttpResponse.json([us1.completedSale])),
    http.get(`*/api/v1/sales/${us1.SALE_ID}`, () =>
      HttpResponse.json(
        { ...us1.completedSale, version: "sale-version-1" },
        { headers: { ETag: '"sale-version-1"' } },
      ),
    ),
    http.post("*/api/v1/returns", () => HttpResponse.json(us2.returnTransaction)),
    http.post("*/api/v1/returns/exchange", () =>
      HttpResponse.json(us2.exchangeTransaction),
    ),
    http.post("*/api/v2/returns/exchange-reviews", () =>
      HttpResponse.json(
        {
          saleId: us1.SALE_ID,
          sourceVersion: "sale-version-1",
          action: "exchange",
          expiresAtUtc: "2026-12-04T10:05:00.000Z",
          reviewToken: "exchange-review",
          reviewDigest: "exchange-digest",
          refundTotal: 0,
          affectedTotal: 11.5,
          replacementTotal: 18,
          balanceDue: 6.5,
          approvalRequired: false,
          replacementLines: [
            {
              productId: us2.OIL_ID,
              variantId: null,
              productName: "Cooking oil 1L",
              quantity: 1,
              unitPrice: 18,
              taxAmount: 0,
              lineTotal: 18,
              taxComponentsJson: "[]",
            },
          ],
          lines: [
            {
              saleLineId: line.id,
              productId: line.productId,
              variantId: null,
              productName: line.productName,
              quantity: 1,
              quantityReturnable: 2,
              originalUnitPrice: 10,
              originalTaxAmount: 1.5,
              lineRefund: 11.5,
              disposition: "ToStock",
            },
          ],
        },
        { headers: { ETag: '"sale-version-1"' } },
      ),
    ),
    http.post("*/api/v2/returns/exchange", () =>
      HttpResponse.json(us2.exchangeTransaction, { status: 201 }),
    ),
    http.post(`*/api/v2/sales/${us1.SALE_ID}/void-reviews`, () =>
      HttpResponse.json(
        {
          saleId: us1.SALE_ID,
          sourceVersion: "sale-version-1",
          action: "void",
          expiresAtUtc: "2026-12-04T10:05:00.000Z",
          reviewToken: "void-review",
          reviewDigest: "void-digest",
          refundTotal: 11.5,
          affectedTotal: 11.5,
          replacementTotal: 0,
          balanceDue: 0,
          approvalRequired: false,
          lines: [],
          replacementLines: [],
        },
        { headers: { ETag: '"sale-version-1"' } },
      ),
    ),
    http.post(`*/api/v2/sales/${us1.SALE_ID}/void`, () =>
      HttpResponse.json(us2.voidedSale),
    ),
    http.post(`*/api/v1/sales/${us1.SALE_ID}/void`, () =>
      HttpResponse.json(us2.voidedSale),
    ),
    http.post(`*/api/v1/sales/${us1.SALE_ID}/receipt/deliver`, async ({ request }) => {
      const body = (await request.json()) as { channel: string };
      return HttpResponse.json(
        body.channel === "Email"
          ? us2.receiptDeliverySuccess
          : us2.receiptDeliveryFailure,
      );
    }),
    http.get("*/api/v1/products", () =>
      HttpResponse.json({
        items: [us2.oilRecord],
        page: 1,
        pageSize: 50,
        totalCount: 1,
      }),
    ),
  ];
}

describe("eligible return quantity", () => {
  it("subtracts already-returned quantity from the original line", () => {
    const line = us1.completedSale.lines[0];
    expect(eligibleReturnQty({ ...line, qtyReturned: "1" })).toBe("1");
  });

  it("uses the server's authoritative returnable quantity when available", () => {
    expect(eligibleReturnQty({ qty: "5", qtyReturned: "1", qtyReturnable: "2" })).toBe(
      "2",
    );
  });
});

describe("sale detail API contract", () => {
  it("validates authoritative sale version, return eligibility, and the strong ETag", async () => {
    server.use(
      http.get(`*/api/v1/sales/${us1.SALE_ID}`, () =>
        HttpResponse.json(
          {
            ...us1.completedSale,
            version: "sale-version-7",
            allowedActions: ["return", "exchange"],
            blockerCodes: [],
            lines: [
              {
                ...us1.completedSale.lines[0],
                qtyReturned: 1,
                qtyReturnable: 1,
                allowedActions: ["return"],
                blockerCodes: [],
              },
            ],
          },
          { headers: { ETag: '"sale-version-7"' } },
        ),
      ),
    );

    const sale = await fetchSale(us1.SALE_ID);

    expect(sale.version).toBe("sale-version-7");
    expect(sale.lines[0]?.qtyReturnable).toBe("1");
    expect(sale.etag).toBe('"sale-version-7"');
  });
});

describe("sale lookup, return, exchange, and void", () => {
  it("reviews with the current ETag and commits with the exact review proof and idempotency key", async () => {
    const reviewRequest: AfterSaleReviewRequest = {
      saleId: us1.SALE_ID,
      action: "return",
      lines: [
        {
          saleLineId: "d9999999-9999-4999-8999-999999999999",
          quantity: "1",
          disposition: "Quarantine",
        },
      ],
    };
    const reviewResponse = {
      saleId: us1.SALE_ID,
      sourceVersion: "sale-version-4",
      action: "return",
      expiresAtUtc: "2026-08-13T10:05:00.000Z",
      reviewToken: "protected-review-proof",
      reviewDigest: "review-digest",
      refundTotal: 11.5,
      affectedTotal: 11.5,
      replacementTotal: 0,
      balanceDue: 0,
      replacementLines: [],
      approvalRequired: false,
      lines: [
        {
          saleLineId: "d9999999-9999-4999-8999-999999999999",
          productId: us1.PRODUCT_ID,
          variantId: null,
          productName: "Sugar 1kg",
          quantity: 1,
          quantityReturnable: 2,
          originalUnitPrice: 10,
          originalTaxAmount: 1.5,
          lineRefund: 11.5,
          disposition: "Quarantine",
        },
      ],
    };
    server.use(
      http.post("*/api/v2/returns/reviews", ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"sale-version-4"');
        return HttpResponse.json(reviewResponse, {
          headers: { ETag: '"sale-version-4"' },
        });
      }),
      http.post("*/api/v2/returns", async ({ request }) => {
        expect(request.headers.get("If-Match")).toBe('"sale-version-4"');
        expect(request.headers.get("Idempotency-Key")).toBe("return-operation-1");
        const body = (await request.json()) as {
          reviewId: string;
          review: { lines: Array<{ quantity: number }> };
        };
        expect(body.reviewId).toBe("protected-review-proof");
        expect(body.review.lines[0]?.quantity).toBe(1);
        return HttpResponse.json(us2.returnTransaction, { status: 201 });
      }),
    );

    const reviewed = await reviewReturn(reviewRequest, '"sale-version-4"');
    expect(reviewed.etag).toBe('"sale-version-4"');
    const committed = await commitReviewedReturn({
      review: reviewRequest,
      reviewed,
      idempotencyKey: "return-operation-1",
    });
    expect(committed.refundTotal).toBe("11.5");
  });

  it("supports finding a prior sale by a search term", async () => {
    const user = userEvent.setup();
    server.use(...afterSaleHandlers());
    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[]}
      />,
    );

    await user.type(screen.getByLabelText(/search sale history/i), "Sugar 1kg");
    await user.click(screen.getByRole("button", { name: /find sale/i }));

    expect(await screen.findByText(/sugar 1kg · 2 total/i)).toBeInTheDocument();
  });

  it("finds a sale by receipt number and returns one line to stock", async () => {
    const user = userEvent.setup();
    const line = us1.completedSale.lines[0];
    server.use(...afterSaleHandlers());
    server.use(
      http.post("*/api/v2/returns/reviews", () =>
        HttpResponse.json(
          {
            saleId: us1.SALE_ID,
            sourceVersion: "sale-version-1",
            action: "return",
            expiresAtUtc: "2026-08-13T10:05:00.000Z",
            reviewToken: "review-proof",
            reviewDigest: "digest",
            refundTotal: 11.5,
            affectedTotal: 11.5,
            replacementTotal: 0,
            balanceDue: 0,
            approvalRequired: false,
            lines: [
              {
                saleLineId: line.id,
                productId: line.productId,
                variantId: null,
                productName: line.productName,
                quantity: 1,
                quantityReturnable: 2,
                originalUnitPrice: 10,
                originalTaxAmount: 1.5,
                lineRefund: 11.5,
                disposition: "ToStock",
              },
            ],
          },
          { headers: { ETag: '"sale-version-1"' } },
        ),
      ),
      http.post("*/api/v2/returns", () =>
        HttpResponse.json(us2.returnTransaction, { status: 201 }),
      ),
    );
    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[productSchema.parse(us2.oilRecord)]}
      />,
    );

    await user.type(screen.getByLabelText(/receipt number/i), "RCP-000001");
    await user.click(screen.getByRole("button", { name: /find sale/i }));
    await user.click(
      await screen.findByRole("checkbox", { name: /select sugar 1kg for return/i }),
    );
    const qtyField = await screen.findByLabelText(/return quantity for sugar 1kg/i);
    await user.clear(qtyField);
    await user.type(qtyField, "1");
    await selectRadixOption(
      user,
      screen.getByLabelText(/disposition for sugar 1kg/i),
      "ToStock",
    );
    const reviewButton = await screen.findByRole("button", {
      name: /review return for sugar 1kg/i,
    });
    expect(reviewButton).toBeEnabled();
    await user.click(reviewButton);
    expect(
      await screen.findByRole("region", { name: /after-sale review/i }),
    ).toHaveTextContent(/refund/i);
    await user.click(screen.getByRole("button", { name: /confirm reviewed return/i }));
    expect(await screen.findByText(/refund/i)).toBeInTheDocument();
  });

  it("records an exchange net settlement from the server", async () => {
    const user = userEvent.setup();
    server.use(...afterSaleHandlers());
    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[productSchema.parse(us2.oilRecord)]}
      />,
    );

    await user.type(screen.getByLabelText(/receipt number/i), "RCP-000001");
    await user.click(screen.getByRole("button", { name: /find sale/i }));
    await user.click(
      await screen.findByRole("checkbox", { name: /select sugar 1kg for return/i }),
    );
    await user.type(
      await screen.findByLabelText(/return quantity for sugar 1kg/i),
      "1",
    );
    await user.click(screen.getByRole("button", { name: /add cooking oil 1l/i }));
    await user.click(screen.getByRole("button", { name: /review exchange/i }));
    expect(
      await screen.findByRole("region", { name: /after-sale review/i }),
    ).toHaveTextContent(/balance due/i);
    await user.click(
      screen.getByRole("button", { name: /confirm reviewed exchange/i }),
    );
    expect(await screen.findByText(/action recorded/i)).toBeInTheDocument();
  });

  it("voids the looked-up sale with a reason", async () => {
    const user = userEvent.setup();
    server.use(...afterSaleHandlers());
    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[productSchema.parse(us2.oilRecord)]}
      />,
    );

    await user.type(screen.getByLabelText(/receipt number/i), "RCP-000001");
    await user.click(screen.getByRole("button", { name: /find sale/i }));
    await user.type(await screen.findByLabelText(/void reason/i), "Wrong register");
    await user.click(screen.getByRole("button", { name: /review void/i }));
    expect(
      await screen.findByRole("region", { name: /after-sale review/i }),
    ).toHaveTextContent(/review void/i);
    await user.click(screen.getByRole("button", { name: /confirm reviewed void/i }));
    expect(await screen.findByText(/the sale was voided/i)).toBeInTheDocument();
  });

  it("surfaces a lookup failure without claiming a sale was found", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/sales/lookup", () =>
        HttpResponse.json(
          { title: "No sale matches that receipt.", status: 404 },
          { status: 404, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    renderWithProviders(
      <AfterSalePanel
        registerId={us1.REGISTER_ID}
        shiftId={us1.SHIFT_ID}
        products={[productSchema.parse(us2.oilRecord)]}
      />,
    );

    await user.type(screen.getByLabelText(/receipt number/i), "RCP-MISSING");
    await user.click(screen.getByRole("button", { name: /find sale/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no sale matches/i);
  });
});

describe("receipt delivery", () => {
  it("shows email success and SMS failure without changing the sale", async () => {
    const user = userEvent.setup();
    server.use(...afterSaleHandlers());
    renderWithProviders(<ReceiptDelivery saleId={us1.SALE_ID} />);

    await user.type(screen.getByLabelText(/email address/i), "customer@kwame.gh");
    await user.click(screen.getByRole("button", { name: /send email/i }));
    expect(await screen.findByText(/email queued/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/sms number/i), "+233200000000");
    await user.click(screen.getByRole("button", { name: /send sms/i }));
    expect(await screen.findByText(/carrier rejected/i)).toBeInTheDocument();
  });
});
