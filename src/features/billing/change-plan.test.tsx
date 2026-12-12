import { describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { ChangeQuote } from "./subscription/change-quote";
import type { BillingPlanChangePreview } from "./api/billing-queries";
import { ChangePlanForm } from "./subscription/change-plan";
import { renderWithProviders } from "../../shared/test/render";
import { billingPlansFixture } from "../../../tests/fixtures/billing-plans";
import { selectRadixOption } from "../../shared/test/select-radix";
import { billingPaymentIntentStorageKey } from "../../shared/auth/billing-recovery-storage";
import { ownerSessionRecord } from "../../shared/test/render";

const terms = {
  planId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  planName: "Professional",
  tier: "Professional",
  billingCycle: "Monthly" as const,
  publishedAmount: 499,
  currency: "GHS",
  features: { purchasing: true },
};

function reviewPayload(
  overrides: Partial<BillingPlanChangePreview> = {},
): BillingPlanChangePreview {
  return {
    selectionStatus: "reviewable",
    resolvedPurpose: "Upgrade",
    currentTerms: { ...terms, planName: "Standard", tier: "Standard" },
    targetTerms: terms,
    quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    expiresAt: "2099-01-01T00:00:00Z",
    baseAmount: 499,
    taxAmount: 0,
    prorationCredit: 0,
    totalAmount: 499,
    effectiveAt: "2098-12-01T00:00:00Z",
    nextRenewalAt: "2099-01-01T00:00:00Z",
    nextRenewalTotal: 499,
    exceededLimits: [],
    requiresAcknowledgement: false,
    commitAction: "pay",
    commitOperation: "create_payment_intent",
    reasonCode: null,
    alternatives: null,
    contactAction: null,
    ...overrides,
  };
}

function mount(subscriptionStatus = "Active") {
  server.use(
    http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
    http.get("*/api/v2/billing/subscription", () =>
      HttpResponse.json({
        id: "11111111-1111-4111-8111-111111111111",
        plan: "Standard",
        status: subscriptionStatus,
        billingCycle: "Monthly",
        currentPeriodStart: "2098-11-01T00:00:00Z",
        currentPeriodEnd: "2098-12-01T00:00:00Z",
        usage: [],
      }),
    ),
  );
  return renderWithProviders(<ChangePlanForm />);
}

describe("published plan change selection", () => {
  it("disables a review when its deadline passes without interaction", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
    try {
      renderWithProviders(
        <ChangeQuote
          preview={reviewPayload({ expiresAt: "2026-12-05T12:00:01Z" })}
          onBack={() => undefined}
        />,
      );
      expect(screen.getByRole("button", { name: "Pay now" })).toBeEnabled();
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      expect(screen.getByRole("button", { name: "Pay now" })).toBeDisabled();
      expect(screen.getByText(/review expired/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
  it("offers one review action and shows server-derived review terms before payment", async () => {
    const user = userEvent.setup();
    let key: string | null = null;
    server.use(
      http.post("*/api/v2/billing/plan-change-previews", ({ request }) => {
        key = request.headers.get("Idempotency-Key");
        return HttpResponse.json(reviewPayload());
      }),
    );
    mount();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    expect(screen.getAllByRole("button", { name: /review plan change/i })).toHaveLength(
      1,
    );
    expect(
      screen.queryByRole("button", {
        name: /preview upgrade|preview scheduled change|preview cycle switch/i,
      }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review plan change" }));
    expect(
      await screen.findByRole("region", { name: "Plan change review" }),
    ).toHaveTextContent(/Standard/);
    expect(
      screen.getByRole("region", { name: "Plan change review" }),
    ).toHaveTextContent(/Professional/);
    expect(screen.getByRole("button", { name: "Pay now" })).toBeEnabled();
    expect(key).toBeTruthy();
  });

  it("does not expose a commit action for an expired review", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/plan-change-previews", () =>
        HttpResponse.json(reviewPayload({ expiresAt: "2000-01-01T00:00:00Z" })),
      ),
    );
    mount();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    await user.click(screen.getByRole("button", { name: "Review plan change" }));
    expect(await screen.findByText(/review expired/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay now" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.queryByRole("region", { name: "Plan change review" }),
    ).not.toBeInTheDocument();
  });

  it("requires limit acknowledgement before scheduling a future plan change", async () => {
    const user = userEvent.setup();
    let requestBody: unknown;
    server.use(
      http.post("*/api/v2/billing/changes", async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({
          id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          plan: "Professional",
          status: "Active",
          billingCycle: "Monthly",
          currentPeriodStart: "2098-12-01T00:00:00Z",
          currentPeriodEnd: "2099-01-01T00:00:00Z",
          usage: [],
        });
      }),
    );
    renderWithProviders(
      <ChangeQuote
        preview={reviewPayload({
          commitAction: "schedule",
          exceededLimits: ["staff"],
          requiresAcknowledgement: true,
        })}
        onBack={() => undefined}
      />,
    );

    const schedule = screen.getByRole("button", { name: /schedule change/i });
    expect(schedule).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /acknowledge/i }));
    expect(schedule).toBeEnabled();
    await user.click(schedule);
    expect(
      await screen.findByText(/change scheduled for the paid period end/i),
    ).toBeInTheDocument();
    expect(requestBody).toEqual({
      quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      acknowledgeExceededLimits: true,
    });
  });

  it("creates a card intent and displays the provider-confirmed payment status", async () => {
    const user = userEvent.setup();
    let requestBody: unknown;
    server.use(
      http.post("*/api/v2/billing/payment-intents", async ({ request }) => {
        requestBody = await request.json();
        expect(request.headers.get("Idempotency-Key")).toBeTruthy();
        return HttpResponse.json({
          intentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          status: "pending",
          authorizationUrl: null,
          approvalMessage: "Waiting for card authorization",
          pollAfterSeconds: 30,
        });
      }),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          status: "succeeded",
          pollAfterSeconds: 30,
        }),
      ),
    );
    renderWithProviders(
      <ChangeQuote preview={reviewPayload()} onBack={() => undefined} />,
    );

    await user.click(screen.getByRole("button", { name: /pay now/i }));
    expect(
      await screen.findByText(/payment succeeded.*waiting for card authorization/i),
    ).toBeInTheDocument();
    expect(requestBody).toEqual({
      quoteId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      methodKind: "card",
    });
    expect(screen.getByRole("button", { name: /pay now/i })).toBeDisabled();
  });

  it("persists an unresolved plan payment so Billing can recover it after navigation", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/payment-intents", () =>
        HttpResponse.json({
          intentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          status: "pending",
          authorizationUrl: null,
          approvalMessage: "Waiting for card authorization",
          pollAfterSeconds: 30,
        }),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          intentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          status: "pending",
          pollAfterSeconds: 30,
        }),
      ),
    );
    renderWithProviders(
      <ChangeQuote preview={reviewPayload()} onBack={() => undefined} />,
    );

    await user.click(screen.getByRole("button", { name: /pay now/i }));
    expect(
      await screen.findByText(/payment pending.*waiting for card authorization/i),
    ).toBeInTheDocument();
    expect(
      sessionStorage.getItem(billingPaymentIntentStorageKey(ownerSessionRecord)),
    ).toBe("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
  });

  it("explains unsupported reviews and unavailable quote values", () => {
    renderWithProviders(
      <ChangeQuote
        preview={reviewPayload({
          quoteId: null,
          expiresAt: "2099-01-01T00:00:00Z",
          commitAction: null,
          targetTerms: terms,
          baseAmount: null,
          totalAmount: null,
          taxAmount: null,
          prorationCredit: null,
          nextRenewalTotal: null,
          effectiveAt: null,
        })}
        onBack={() => undefined}
      />,
    );

    expect(screen.getByText(/^effective$/i).parentElement).toHaveTextContent(
      "Unavailable",
    );
    expect(screen.getByText(/due now, including tax/i).parentElement).toHaveTextContent(
      "Unavailable",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /no supported payment or scheduling action/i,
    );
    expect(screen.getByRole("button", { name: /schedule change/i })).toBeDisabled();
  });

  it("shows a sales contact action when the selected plan needs sales review", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/plan-change-previews", () =>
        HttpResponse.json(
          reviewPayload({
            selectionStatus: "contact_sales",
            contactAction: "Talk to our team about this plan.",
          }),
        ),
      ),
    );
    mount();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    await user.click(screen.getByRole("button", { name: /review plan change/i }));

    expect(
      await screen.findByText(/talk to our team about this plan/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /contact sales/i })).toHaveAttribute(
      "href",
      expect.stringContaining("mailto:"),
    );
  });

  it("explains blocked plan changes and their alternatives", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/plan-change-previews", () =>
        HttpResponse.json(
          reviewPayload({
            selectionStatus: "blocked",
            reasonCode: "combined_upgrade_cycle_unsupported",
            alternatives: ["Review an upgrade on the current cycle"],
          }),
        ),
      ),
    );
    mount();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    await user.selectOptions(screen.getByLabelText(/billing cycle/i), "Annual");
    await user.click(screen.getByRole("button", { name: /review plan change/i }));

    const unavailable = await screen.findByRole("alert", {
      name: /plan change unavailable/i,
    });
    expect(unavailable).toHaveTextContent(/cannot be combined/i);
    expect(unavailable).toHaveTextContent(/review an upgrade on the current cycle/i);
  });

  it("does not create a quote when the selected plan and cycle are unchanged", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/plan-change-previews", () =>
        HttpResponse.json(reviewPayload({ selectionStatus: "no_change" })),
      ),
    );
    mount();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "plan-standard",
    );
    await user.click(screen.getByRole("button", { name: /review plan change/i }));

    expect(
      await screen.findByText(/already have this plan and billing cycle/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: /plan change review/i }),
    ).not.toBeInTheDocument();
  });

  it("directs read-only billing accounts to recovery before changing plans", async () => {
    mount("PastDue");

    expect(
      await screen.findByText(/recover billing before changing plans/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /go to billing recovery/i }),
    ).toHaveAttribute("href", "#billing-recovery");
  });

  it("uses a safe fallback explanation for other blocked plan changes", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/plan-change-previews", () =>
        HttpResponse.json(
          reviewPayload({
            selectionStatus: "blocked",
            reasonCode: "some_other_blocker",
            alternatives: null,
          }),
        ),
      ),
    );
    mount();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    await user.click(screen.getByRole("button", { name: /review plan change/i }));

    expect(
      await screen.findByRole("alert", { name: /plan change unavailable/i }),
    ).toHaveTextContent(
      /refresh billing and choose a currently supported plan change/i,
    );
  });
});
