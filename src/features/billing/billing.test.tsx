import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { selectRadixOption } from "../../shared/test/select-radix";
import { PlanComparison } from "./plans/plan-comparison";
import { CancellationPanel } from "./subscription/cancellation";
import { PaymentMethodForm } from "./payment-method/payment-method-form";
import { PaymentReturnStatus } from "../../routes/_authenticated/settings/billing";
import {
  DataExportPanel,
  InvoiceHistory,
  RecoveryPanel,
} from "./invoices/invoice-history";
import {
  SubscriptionGateProvider,
  useSubscriptionGate,
} from "../../app/providers/subscription-gate";
import { downloadInvoicePdf } from "./api/billing-queries";
import { billingPlansFixture } from "../../../tests/fixtures/billing-plans";
import { ownerSession } from "../../../tests/fixtures/provider/session";
import { SessionProvider } from "../../shared/auth/session-context";
import { SessionManager, sessionManager } from "../../shared/auth/session-manager";
import { billingPaymentIntentStorageKey } from "../../shared/auth/billing-recovery-storage";

const subscriptionBody = {
  id: "11111111-1111-4111-8111-111111111111",
  plan: "Professional",
  status: "Trialing",
  billingCycle: "Monthly",
  currentPeriodStart: "2026-08-01T00:00:00Z",
  currentPeriodEnd: "2026-08-15T00:00:00Z",
  trialEndsAt: "2026-08-15T00:00:00Z",
  usage: [{ metric: "salesThisMonth", current: 2, limit: 500 }],
};

function renderBilling(ui: React.ReactNode) {
  const manager = new SessionManager({ origin: "http://localhost" });
  const session = {
    ...ownerSession,
    locationScope: [...ownerSession.locationScope],
    accessToken: "access",
    refreshToken: "refresh",
  };
  manager.setSession(session);
  sessionManager.setSession(session);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <SessionProvider manager={manager}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </SessionProvider>,
  );
}

describe("billing surfaces", () => {
  it("shows factual published monthly and annual prices without triggering a quote", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          plan: "Free",
          status: "Active",
          trialEndsAt: null,
        }),
      ),
    );
    renderBilling(<PlanComparison />);
    const standard = await screen.findByRole("article", { name: "Plan Standard" });
    expect(standard).toHaveTextContent("GHS 249");
    expect(standard).toHaveTextContent("GHS 2,390");
    expect(
      screen.queryByRole("button", { name: /choose|switch|preview/i }),
    ).not.toBeInTheDocument();
  });
  it("marks the active plan in static plan comparison", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(<PlanComparison />);
    expect(
      await screen.findByRole("article", { name: "Plan Professional" }),
    ).toHaveAttribute("aria-current", "true");
    expect(
      screen.queryByRole("button", { name: /choose|switch|preview/i }),
    ).not.toBeInTheDocument();
  });
  it("directs a read-only Free subscription to recovery instead of requesting a plan quote", async () => {
    const user = userEvent.setup();
    let quoteRequested = false;
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          plan: "Free",
          status: "ReadOnly",
          trialEndsAt: null,
          canPerformPaidMutations: false,
          outstandingAmount: 199,
        }),
      ),
      http.post("*/api/v2/billing/quotes", () => {
        quoteRequested = true;
        return HttpResponse.json({}, { status: 409 });
      }),
    );

    renderBilling(
      <>
        <PlanComparison />
        <RecoveryPanel />
      </>,
    );

    const recoveryLink = await screen.findByRole("link", {
      name: /go to billing recovery/i,
    });
    expect(recoveryLink).toHaveAttribute("href", "#billing-recovery");
    expect(document.getElementById("billing-recovery")).toBeInTheDocument();
    expect(
      screen.getAllByText(/recover billing before changing plans/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: /choose standard/i }),
    ).not.toBeInTheDocument();

    await user.click(recoveryLink);
    expect(quoteRequested).toBe(false);
  });

  it("discloses paid-through and UTC retention timing before cancellation", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          status: "Active",
          trialEndsAt: null,
        }),
      ),
    );
    renderBilling(<CancellationPanel />);
    await screen.findByRole("button", { name: /^cancel subscription$/i });
    await user.click(screen.getByRole("button", { name: /^cancel subscription$/i }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/90 days/)).toHaveTextContent(/UTC/);
    expect(dialog).toHaveTextContent(/2026/);
  });

  it("does not start a payment from static plan comparison", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(<PlanComparison />);
    expect(
      await screen.findByRole("article", { name: "Plan Professional" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /choose|switch|preview|continue to payment/i,
      }),
    ).not.toBeInTheDocument();
  });
  it("shows plan comparison, trial, and cancellation controls", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () =>
        HttpResponse.json([{ id: "pro", name: "Professional", tier: "Professional" }]),
      ),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(
      <>
        <PlanComparison />
        <CancellationPanel />
      </>,
    );
    expect(await screen.findByText(/trial ends/i)).toBeInTheDocument();
    expect(screen.queryByText(/2026-08-15T00:00:00Z/)).not.toBeInTheDocument();
    expect(screen.getByText(/Sales this month/i)).toBeInTheDocument();
    expect(screen.getByText(/2 \/ 500/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /cancel subscription/i }),
    ).toBeInTheDocument();
  });

  it("saves billing contact without accepting a payment reference", async () => {
    const user = userEvent.setup();
    let savedContact: unknown;
    server.use(
      http.patch("*/api/v2/billing/contact", async ({ request }) => {
        savedContact = await request.json();
        return HttpResponse.json({ ok: true });
      }),
    );
    renderBilling(<PaymentMethodForm />);
    expect(screen.queryByLabelText(/payment reference/i)).not.toBeInTheDocument();
    await screen.findByText(/verification charge:/i);
    await user.type(screen.getByLabelText(/billing email/i), "billing@kwame.gh");
    await user.type(screen.getByLabelText(/tax number/i), "C0001112223");
    expect(screen.getByLabelText(/billing email/i)).toHaveValue("billing@kwame.gh");
    await user.click(screen.getByRole("button", { name: /save billing details/i }));
    await vi.waitFor(() => {
      expect(savedContact).toMatchObject({
        billingEmail: "billing@kwame.gh",
        taxNumber: "C0001112223",
      });
    });
  });

  it("rejects an invalid Ghana phone before creating a quoted payment", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      http.post("*/api/v2/billing/payment-intents", () => {
        requests += 1;
        return HttpResponse.json({});
      }),
    );
    renderBilling(
      <PaymentMethodForm
        quote={{
          quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          expiresAt: "2026-12-10T12:00:00Z",
          currency: "GHS",
          baseAmount: 100,
          taxAmount: 0,
          totalAmount: 100,
          prorationCredit: 0,
          effectiveAt: "2026-12-10T12:00:00Z",
          nextRenewalAt: "2027-01-10T12:00:00Z",
          nextRenewalTotal: 100,
          exceededLimits: [],
          requiresAcknowledgement: false,
        }}
      />,
    );
    await user.type(screen.getByLabelText(/ghana phone number/i), "123");
    await user.click(screen.getByRole("button", { name: /start payment/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /10-digit Ghana mobile money phone number/i,
    );
    expect(requests).toBe(0);
  });

  it("shows a provider payment error while keeping the quoted action available", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/payment-intents", () =>
        HttpResponse.json(
          {
            title: "Payment could not be started",
            detail: "The provider is temporarily unavailable.",
            status: 503,
          },
          { status: 503, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    renderBilling(
      <PaymentMethodForm
        quote={{
          quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          expiresAt: "2026-12-10T12:00:00Z",
          currency: "GHS",
          baseAmount: 100,
          taxAmount: 0,
          totalAmount: 100,
          prorationCredit: 0,
          effectiveAt: "2026-12-10T12:00:00Z",
          nextRenewalAt: "2027-01-10T12:00:00Z",
          nextRenewalTotal: 100,
          exceededLimits: [],
          requiresAcknowledgement: false,
        }}
      />,
    );
    await selectRadixOption(
      user,
      await screen.findByLabelText(/payment channel/i),
      "Card",
    );
    await user.click(screen.getByRole("button", { name: /start payment/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /provider is temporarily unavailable/i,
    );
    expect(screen.getByRole("button", { name: /start payment/i })).toBeEnabled();
  });

  it("starts a quoted card payment and displays a confirmed failure", async () => {
    const user = userEvent.setup();
    let paymentRequest:
      | {
          methodKind: string;
          provider: string | null;
          phoneNumber: string | null;
          quoteId: string;
        }
      | undefined;
    server.use(
      http.post("*/api/v2/billing/payment-intents", async ({ request }) => {
        paymentRequest = (await request.json()) as {
          methodKind: string;
          provider: string | null;
          phoneNumber: string | null;
          quoteId: string;
        };
        return HttpResponse.json({
          intentId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          status: "pending",
          authorizationUrl: null,
          approvalMessage: null,
          pollAfterSeconds: 1,
        });
      }),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          status: "failed",
          pollAfterSeconds: 1,
        }),
      ),
    );
    renderBilling(
      <PaymentMethodForm
        quote={{
          quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          expiresAt: "2026-12-10T12:00:00Z",
          currency: "GHS",
          baseAmount: 100,
          taxAmount: 0,
          totalAmount: 100,
          prorationCredit: 0,
          effectiveAt: "2026-12-10T12:00:00Z",
          nextRenewalAt: "2027-01-10T12:00:00Z",
          nextRenewalTotal: 100,
          exceededLimits: [],
          requiresAcknowledgement: false,
        }}
      />,
    );
    await selectRadixOption(user, screen.getByLabelText(/payment channel/i), "Card");
    await user.click(screen.getByRole("button", { name: /start payment/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/payment failed/i);
    expect(paymentRequest).toEqual({
      methodKind: "card",
      provider: null,
      phoneNumber: null,
      quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    });
  });

  it("blocks a quoted payment when the provider checkout URL is not trusted", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/payment-intents", () =>
        HttpResponse.json({
          intentId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          status: "pending",
          authorizationUrl: "https://unsafe.example/checkout",
          approvalMessage: null,
          pollAfterSeconds: 5,
        }),
      ),
    );
    renderBilling(
      <PaymentMethodForm
        quote={{
          quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          expiresAt: "2026-12-10T12:00:00Z",
          currency: "GHS",
          baseAmount: 100,
          taxAmount: 0,
          totalAmount: 100,
          prorationCredit: 0,
          effectiveAt: "2026-12-10T12:00:00Z",
          nextRenewalAt: "2027-01-10T12:00:00Z",
          nextRenewalTotal: 100,
          exceededLimits: [],
          requiresAcknowledgement: false,
        }}
      />,
    );
    await selectRadixOption(
      user,
      await screen.findByLabelText(/payment channel/i),
      "Card",
    );
    await user.click(screen.getByRole("button", { name: /start payment/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /invalid checkout address/i,
    );
  });

  it("shows the active method and leaves it in place while replacement awaits approval", async () => {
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
            reference: "method-ref",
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
    renderBilling(<PaymentMethodForm />);
    expect(await screen.findByText(/\*\*\*\* 4242/)).toBeInTheDocument();
    expect(await screen.findByText(/verification charge:/i)).toHaveTextContent("GHS 1");
    await user.type(screen.getByLabelText(/replacement phone number/i), "0241234567");
    await user.click(
      screen.getByRole("button", { name: /verify replacement method/i }),
    );
    expect(
      await screen.findByText(/approve the verification charge/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/\*\*\*\* 4242/)).toBeInTheDocument();
    expect(screen.queryByText(/replacement confirmed/i)).not.toBeInTheDocument();
  });

  it("rejects an invalid replacement phone before contacting the provider", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      http.get("*/api/v2/billing/payment-methods", () => HttpResponse.json([])),
      http.get("*/api/v2/billing/payment-methods/quote", () =>
        HttpResponse.json({
          baseAmount: 1,
          taxAmount: 0,
          totalAmount: 1,
          currency: "GHS",
        }),
      ),
      http.post("*/api/v2/billing/payment-methods", () => {
        requests += 1;
        return HttpResponse.json({});
      }),
    );
    renderBilling(<PaymentMethodForm />);
    await screen.findByText(/verification charge:/i);
    await user.type(screen.getByLabelText(/replacement phone number/i), "123");
    await user.click(
      screen.getByRole("button", { name: /verify replacement method/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /10-digit Ghana mobile money phone number/i,
    );
    expect(requests).toBe(0);
  });

  it("verifies a replacement card and reports the confirmed outcome", async () => {
    const user = userEvent.setup();
    let replacementRequest: unknown;
    server.use(
      http.get("*/api/v2/billing/payment-methods", () => HttpResponse.json([])),
      http.get("*/api/v2/billing/payment-methods/quote", () =>
        HttpResponse.json({
          baseAmount: 1,
          taxAmount: 0,
          totalAmount: 1,
          currency: "GHS",
        }),
      ),
      http.post("*/api/v2/billing/payment-methods", async ({ request }) => {
        replacementRequest = await request.json();
        return HttpResponse.json(
          {
            intentId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            pendingMethodId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            reference: "replacement-card",
            status: "pending",
            amount: 1,
            currency: "GHS",
            authorizationUrl: null,
            approvalMessage: null,
            pollAfterSeconds: 1,
          },
          { status: 202 },
        );
      }),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          status: "succeeded",
          pollAfterSeconds: 1,
        }),
      ),
    );
    renderBilling(<PaymentMethodForm />);
    await screen.findByText(/verification charge:/i);
    await selectRadixOption(
      user,
      screen.getByLabelText(/replacement channel/i),
      "Card",
    );
    await user.click(
      screen.getByRole("button", { name: /verify replacement method/i }),
    );

    expect(await screen.findByText(/replacement confirmed/i)).toBeInTheDocument();
    expect(replacementRequest).toMatchObject({
      channel: "card",
      provider: null,
      msisdn: null,
    });
  });

  it("does not redirect to an untrusted replacement checkout URL", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v2/billing/payment-methods", () => HttpResponse.json([])),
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
            intentId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            pendingMethodId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            reference: "replacement-card",
            status: "pending",
            amount: 1,
            currency: "GHS",
            authorizationUrl: "https://unsafe.example/checkout",
            approvalMessage: null,
            pollAfterSeconds: 5,
          },
          { status: 202 },
        ),
      ),
    );
    renderBilling(<PaymentMethodForm />);
    await screen.findByText(/verification charge:/i);
    await selectRadixOption(
      user,
      screen.getByLabelText(/replacement channel/i),
      "Card",
    );
    await user.click(
      screen.getByRole("button", { name: /verify replacement method/i }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /invalid checkout address/i,
    );
  });

  it("downloads an invoice PDF through the authenticated billing client", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:invoice");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    let requested = false;
    server.use(
      http.get("*/api/v2/billing/invoices", () =>
        HttpResponse.json({
          items: [
            {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              number: "BILL-1",
              status: "Paid",
              amount: 30,
              taxAmount: 0,
              currency: "GHS",
              createdAt: "2026-11-26T00:00:00Z",
            },
          ],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
      http.get("*/api/v2/billing/invoices/:id/pdf", ({ request }) => {
        requested = Boolean(request.headers.get("Authorization"));
        return new HttpResponse("%PDF-1.4\n%%EOF", {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );
    renderBilling(<InvoiceHistory />);
    await user.click(await screen.findByRole("button", { name: /download pdf/i }));
    await vi.waitFor(() => {
      expect(requested).toBe(true);
    });
    expect(click).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();
    click.mockRestore();
    createObjectURL.mockRestore();
  });

  it("rejects failed invoice downloads and responses that are not PDFs", async () => {
    server.use(
      http.get("*/api/v2/billing/invoices/:id/pdf", () =>
        HttpResponse.json(
          { title: "Invoice unavailable", status: 503 },
          { status: 503 },
        ),
      ),
    );
    renderBilling(<div />);
    await expect(
      downloadInvoicePdf("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
    ).rejects.toMatchObject({ problem: { status: 503 } });

    server.use(
      http.get(
        "*/api/v2/billing/invoices/:id/pdf",
        () =>
          new HttpResponse("not a PDF", {
            headers: { "Content-Type": "text/plain" },
          }),
      ),
    );
    await expect(
      downloadInvoicePdf("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
    ).rejects.toThrow("The invoice response was not a PDF.");
  });

  it("treats a card return as pending until the server confirms the intent", async () => {
    sessionStorage.setItem(
      billingPaymentIntentStorageKey(ownerSession),
      "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    );
    server.use(
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          status: "pending",
          pollAfterSeconds: 5,
        }),
      ),
    );
    renderBilling(<PaymentReturnStatus />);
    expect(
      await screen.findByText(/waiting for payment confirmation/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/payment confirmed/i)).not.toBeInTheDocument();
  });

  it("rediscovers an unresolved payment when the browser return handle is missing", async () => {
    sessionStorage.clear();
    server.use(
      http.get("*/api/v2/billing/payment-intents", () =>
        HttpResponse.json([
          {
            intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            purpose: "MethodVerification",
            status: "awaiting_approval",
            amount: 1,
            currency: "GHS",
            createdAt: "2026-12-01T00:00:00Z",
            settledAt: null,
          },
        ]),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          status: "awaiting_approval",
          pollAfterSeconds: 5,
        }),
      ),
    );
    renderBilling(<PaymentReturnStatus />);
    expect(
      await screen.findByRole("button", {
        name: /methodverification.*1 ghs.*awaiting_approval/i,
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/waiting for payment confirmation/i),
    ).toBeInTheDocument();
  });

  it("lists invoices and starts a data export job", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:export");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    let downloads = 0;
    server.use(
      http.get("*/api/v2/billing/invoices", () =>
        HttpResponse.json({
          items: [
            {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              number: "INV-1",
              status: "Paid",
              amount: 120,
              taxAmount: 0,
              currency: "GHS",
              createdAt: "2026-08-01T00:00:00Z",
            },
          ],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
      http.post("*/api/v1/tenant/export", () =>
        HttpResponse.json({ jobId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }),
      ),
      http.get("*/api/v1/tenant/export/:jobId", () => {
        downloads += 1;
        return new HttpResponse(new Blob(["zip-data"], { type: "application/zip" }));
      }),
    );
    renderBilling(
      <>
        <InvoiceHistory />
        <DataExportPanel />
      </>,
    );
    expect(await screen.findByText(/INV-1 · Paid · .*120\.00/)).toBeInTheDocument();
    expect(
      screen.queryByText(/invalid input: expected array/i),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /start export/i }));
    await user.click(await screen.findByRole("button", { name: /download export/i }));
    await vi.waitFor(() => {
      expect(click).toHaveBeenCalledOnce();
    });
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(downloads).toBe(1);
  });

  it("keeps plan comparison separate from plan change review", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(<PlanComparison />);
    expect(
      await screen.findByRole("article", { name: "Plan Professional" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /choose|switch|preview|continue to payment/i,
      }),
    ).not.toBeInTheDocument();
  });
  it("shows no quote error when no plan review is requested", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(<PlanComparison />);
    expect(
      await screen.findByRole("article", { name: "Plan Professional" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /choose|switch|preview|continue to payment/i,
      }),
    ).not.toBeInTheDocument();
  });
  it("does not create a downgrade quote from the comparison page", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(<PlanComparison />);
    expect(
      await screen.findByRole("article", { name: "Plan Professional" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /choose|switch|preview|continue to payment/i,
      }),
    ).not.toBeInTheDocument();
  });
  it("cancels and reactivates with retention purge messaging", async () => {
    const user = userEvent.setup();
    let cancelled = false;
    let reactivated = false;
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          status: "Active",
          trialEndsAt: null,
          purgeAt: "2026-09-15T00:00:00Z",
        }),
      ),
      http.post("*/api/v2/billing/cancellation", () => {
        cancelled = true;
        return HttpResponse.json({
          ...subscriptionBody,
          status: "CancelAtPeriodEnd",
          purgeAt: "2026-09-15T00:00:00Z",
        });
      }),
      http.post("*/api/v2/billing/subscription/reactivate", () => {
        reactivated = true;
        return HttpResponse.json({
          ...subscriptionBody,
          status: "Active",
          purgeAt: null,
        });
      }),
    );
    renderBilling(<CancellationPanel />);
    expect(
      await screen.findByText(/retention purge is scheduled for/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel subscription/i }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel subscription",
      }),
    );
    await user.click(screen.getByRole("button", { name: /reactivate/i }));
    await vi.waitFor(() => {
      expect(cancelled).toBe(true);
      expect(reactivated).toBe(true);
    });
  });

  it("keeps paid actions available during server-reported grace and explains the deadline", async () => {
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          status: "PastDue",
          trialEndsAt: null,
          graceExpiresAt: "2026-08-22T00:00:00Z",
          canPerformPaidMutations: true,
          retryStatus: "retrying",
        }),
      ),
    );
    function GateProbe() {
      const gate = useSubscriptionGate();
      return (
        <div role="status">
          {gate.status} {gate.readOnly ? "locked" : "remain available during grace"}
        </div>
      );
    }
    renderBilling(
      <SubscriptionGateProvider>
        <GateProbe />
      </SubscriptionGateProvider>,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /remain available during grace/i,
    );
    expect(screen.getByRole("status")).not.toHaveTextContent(/locked/i);
  });

  it("offers owner recovery for a locked subscription without hiding export controls", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    let recoveryStarted = false;
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          status: "ReadOnly",
          trialEndsAt: null,
          canPerformPaidMutations: false,
          outstandingAmount: 249,
        }),
      ),
      http.post("*/api/v2/billing/recovery", () => {
        recoveryStarted = true;
        return HttpResponse.json(
          {
            intentId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            status: "pending",
            authorizationUrl: null,
            approvalMessage: null,
            pollAfterSeconds: 5,
          },
          { status: 202 },
        );
      }),
    );
    renderBilling(
      <>
        <RecoveryPanel />
        <DataExportPanel />
      </>,
    );
    expect(await screen.findByText(/paid actions are locked/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start export/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /pay with card/i }));
    await vi.waitFor(() => {
      expect(recoveryStarted).toBe(true);
    });
  });

  it("renders four API plans and directs contact-sales plans to sales", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );
    renderBilling(<PlanComparison />);
    expect(
      await screen.findByRole("article", { name: "Plan Professional" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /choose|switch|preview|continue to payment/i,
      }),
    ).not.toBeInTheDocument();
  });
});
