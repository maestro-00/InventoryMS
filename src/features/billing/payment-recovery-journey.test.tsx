import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { PaymentMethodForm } from "./payment-method/payment-method-form";
import { server } from "../../shared/test/msw/server";
import { renderWithProviders } from "../../shared/test/render";

describe("owner billing recovery journey", () => {
  it("keeps the verified method active while the replacement awaits provider approval", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v2/billing/payment-methods", () =>
        HttpResponse.json([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            kind: "card",
            status: "Active",
            provider: "paystack",
            maskedIdentifier: "**** 4242",
            brand: "Visa",
            expiryMonth: 12,
            expiryYear: 2028,
            renewalMode: "Automatic",
          },
        ]),
      ),
      http.get("*/api/v2/billing/payment-methods/quote", () =>
        HttpResponse.json({
          baseAmount: 1,
          taxAmount: 0,
          totalAmount: 1,
          currency: "GHS",
        }),
      ),
      http.post("*/api/v2/billing/payment-methods", () =>
        HttpResponse.json(
          {
            intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            pendingMethodId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            reference: "method-test-ref",
            status: "awaiting_approval",
            amount: 1,
            currency: "GHS",
            authorizationUrl: null,
            approvalMessage: "Approve the verification charge",
            pollAfterSeconds: 5,
          },
          { status: 202 },
        ),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          status: "awaiting_approval",
          pollAfterSeconds: 5,
        }),
      ),
    );
    renderWithProviders(<PaymentMethodForm />);
    expect(await screen.findByText(/verification charge:/i)).toHaveTextContent("GHS 1");
    expect(await screen.findByText(/\*\*\*\* 4242/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/replacement phone number/i), "0241234567");
    await user.click(
      screen.getByRole("button", { name: /verify replacement method/i }),
    );
    expect(await screen.findByText(/replacement pending/i)).toBeInTheDocument();
    expect(screen.getByText(/\*\*\*\* 4242/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /verify replacement method/i }),
    ).toBeDisabled();
  });
});
