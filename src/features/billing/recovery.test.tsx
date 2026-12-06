import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { RecoveryPanel } from "./invoices/invoice-history";
import { SessionProvider } from "../../shared/auth/session-context";
import { SessionManager, sessionManager } from "../../shared/auth/session-manager";
import { ownerSession } from "../../../tests/fixtures/provider/session";
import {
  billingPaymentIntentStorageKey,
  billingRecoveryStorageKey,
} from "../../shared/auth/billing-recovery-storage";
import { selectRadixOption } from "../../shared/test/select-radix";

const intentId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const pending = {
  intentId,
  status: "pending",
  authorizationUrl: null,
  approvalMessage: null,
  pollAfterSeconds: 60,
};
const locked = {
  id: "11111111-1111-4111-8111-111111111111",
  plan: "Standard",
  status: "ReadOnly",
  billingCycle: "Monthly",
  currentPeriodStart: "2026-10-01T00:00:00Z",
  currentPeriodEnd: "2026-11-01T00:00:00Z",
  canPerformPaidMutations: false,
  outstandingAmount: 249,
  usage: [],
  methodSummary: {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "Card",
    provider: "paystack",
    maskedIdentifier: "**** 4242",
    renewalMode: "Automatic",
  },
};
function mountRecovery(tenantId: string = ownerSession.tenantId) {
  const manager = new SessionManager({ origin: "http://localhost" });
  const session = {
    ...ownerSession,
    tenantId,
    locationScope: [...ownerSession.locationScope],
    accessToken: "access",
    refreshToken: "refresh",
  };
  manager.setSession(session);
  sessionManager.setSession(session);
  return render(
    <SessionProvider manager={manager}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RecoveryPanel />
      </QueryClientProvider>
    </SessionProvider>,
  );
}
beforeEach(() => {
  sessionStorage.clear();
  server.use(
    http.get("*/api/v2/billing/subscription", () => HttpResponse.json(locked)),
    http.get("*/api/v2/billing/payment-intents/:id", () => HttpResponse.json(pending)),
  );
});

describe("recovery payment handoff and replay", () => {
  it("offers the validated hosted checkout URL when there is no saved card", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({ ...locked, methodSummary: null }),
      ),
      http.post("*/api/v2/billing/recovery", () =>
        HttpResponse.json(
          { ...pending, authorizationUrl: "https://checkout.paystack.com/recovery" },
          { status: 202 },
        ),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          ...pending,
          authorizationUrl: "https://checkout.paystack.com/recovery",
        }),
      ),
    );
    mountRecovery();
    await user.click(
      await screen.findByRole("button", {
        name: /recover with saved card|pay with card/i,
      }),
    );
    expect(
      await screen.findByRole("link", { name: /continue.*checkout/i }),
    ).toHaveAttribute("href", "https://checkout.paystack.com/recovery");
  });

  it("rejects an unsafe checkout destination and keeps the payment pending", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/recovery", () =>
        HttpResponse.json(
          { ...pending, authorizationUrl: "https://unsafe.example/collect" },
          { status: 202 },
        ),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          ...pending,
          authorizationUrl: "https://unsafe.example/collect",
        }),
      ),
    );
    mountRecovery();
    await user.click(
      await screen.findByRole("button", { name: /recover with saved card/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /invalid checkout|invalid payment|invalid.*address/i,
    );
    expect(screen.queryByRole("link", { name: /checkout/i })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /recover with saved card/i }),
    ).toBeDisabled();
  });

  it("retains one owner action key after an uncertain request error", async () => {
    const user = userEvent.setup();
    const keys: (string | null)[] = [];
    server.use(
      http.post("*/api/v2/billing/recovery", ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        return HttpResponse.json(
          {
            status: 503,
            title: "Payment status unavailable",
            detail: "Check the same payment before retrying.",
          },
          { status: 503 },
        );
      }),
    );
    mountRecovery();
    const action = await screen.findByRole("button", {
      name: /recover with saved card/i,
    });
    await user.click(action);
    await screen.findByText(/check the same payment/i);
    await user.click(action);
    await vi.waitFor(() => {
      expect(keys).toHaveLength(2);
    });
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it("restores a pending recovery on remount without allowing another collection", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.post("*/api/v2/billing/recovery", () => {
        calls++;
        return HttpResponse.json(pending, { status: 202 });
      }),
    );
    const view = mountRecovery();
    await user.click(
      await screen.findByRole("button", { name: /recover with saved card/i }),
    );
    expect(
      await screen.findByText(/waiting for payment confirmation/i),
    ).toBeInTheDocument();
    view.unmount();
    mountRecovery();
    expect(
      await screen.findByText(/waiting for payment confirmation/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /recover with saved card/i }),
    ).toBeDisabled();
    expect(calls).toBe(1);
  });

  it("migrates a legacy pending attempt and confirms it through the current status endpoint", async () => {
    sessionStorage.setItem("billing-payment-intent", intentId);
    sessionStorage.setItem(
      `billing-recovery:${ownerSession.tenantId}`,
      JSON.stringify({
        key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        methodKind: "card",
        expectedTotalAmount: 249,
        expectedCurrency: "GHS",
        intentId,
        status: "pending",
      }),
    );
    let statusReads = 0;
    server.use(
      http.get("*/api/v2/billing/payment-intents/:id", () => {
        statusReads++;
        return HttpResponse.json(pending);
      }),
    );

    mountRecovery();

    expect(
      await screen.findByText(/reopening billing checks the same payment/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /recover with saved card/i }),
    ).toBeDisabled();
    expect(sessionStorage.getItem(billingPaymentIntentStorageKey(ownerSession))).toBe(
      intentId,
    );
    expect(sessionStorage.getItem(billingRecoveryStorageKey(ownerSession))).toContain(
      intentId,
    );
    expect(sessionStorage.getItem("billing-payment-intent")).toBe(intentId);
    expect(
      sessionStorage.getItem(`billing-recovery:${ownerSession.tenantId}`),
    ).not.toBeNull();
    expect(statusReads).toBeGreaterThan(0);
  });

  it("blocks a new recovery when an old attempt has no authoritative status reference", async () => {
    sessionStorage.setItem(
      `billing-recovery:${ownerSession.tenantId}`,
      JSON.stringify({
        key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        methodKind: "card",
        expectedTotalAmount: 249,
        expectedCurrency: "GHS",
      }),
    );

    mountRecovery();

    expect(
      await screen.findByText(/older recovery request has no status reference/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /recover with saved card/i }),
    ).toBeDisabled();
    expect(
      sessionStorage.getItem(`billing-recovery:${ownerSession.tenantId}`),
    ).not.toBeNull();
  });

  it("uses a new action key only after a definitive payment failure", async () => {
    const user = userEvent.setup();
    const keys: (string | null)[] = [];
    server.use(
      http.post("*/api/v2/billing/recovery", ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        return HttpResponse.json({ ...pending, status: "failed" }, { status: 202 });
      }),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({ intentId, status: "failed", pollAfterSeconds: 0 }),
      ),
    );
    mountRecovery();
    const action = await screen.findByRole("button", {
      name: /recover with saved card/i,
    });
    await user.click(action);
    expect(await screen.findByRole("alert")).toHaveTextContent(/payment failed/i);
    await user.click(action);
    await vi.waitFor(() => {
      expect(keys).toHaveLength(2);
    });
    expect(keys[1]).not.toBe(keys[0]);
  });
  it("requires a fresh price review after the server confirms no collection was prepared", async () => {
    const user = userEvent.setup();
    let price = 249;
    const keys: (string | null)[] = [];
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({ ...locked, outstandingAmount: price }),
      ),
      http.post("*/api/v2/billing/recovery", ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        if (keys.length > 1) return HttpResponse.json(pending, { status: 202 });
        price = 299;
        return HttpResponse.json(
          {
            status: 409,
            title: "Recovery price changed",
            detail: "Review the current price before a new payment.",
            code: "billing_recovery_quote_changed",
          },
          { status: 409 },
        );
      }),
    );
    mountRecovery();
    await user.click(
      await screen.findByRole("button", { name: /recover with saved card/i }),
    );
    await user.click(
      await screen.findByRole("button", { name: /review current recovery price/i }),
    );
    expect(await screen.findByText(/299\.00/)).toBeInTheDocument();
    expect(keys).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /recover with saved card/i }));
    await vi.waitFor(() => {
      expect(keys).toHaveLength(2);
    });
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("does not restore another business's pending recovery", async () => {
    const user = userEvent.setup();
    let reads = 0;
    server.use(
      http.post("*/api/v2/billing/recovery", () =>
        HttpResponse.json(pending, { status: 202 }),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () => {
        reads++;
        return HttpResponse.json(pending);
      }),
    );
    const view = mountRecovery();
    await user.click(
      await screen.findByRole("button", { name: /recover with saved card/i }),
    );
    await vi.waitFor(() => {
      expect(reads).toBe(1);
    });
    view.unmount();
    mountRecovery("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(
      await screen.findByRole("button", { name: /recover with saved card/i }),
    ).toBeEnabled();
    expect(reads).toBe(1);
  });

  it("resumes a checkout that finished initializing after the first response", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/recovery", () =>
        HttpResponse.json(pending, { status: 202 }),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({
          ...pending,
          authorizationUrl: "https://checkout.paystack.com/resumed",
        }),
      ),
    );
    mountRecovery();
    await user.click(
      await screen.findByRole("button", { name: /recover with saved card/i }),
    );
    expect(
      await screen.findByRole("link", { name: /continue.*checkout/i }),
    ).toHaveAttribute("href", "https://checkout.paystack.com/resumed");
  });

  it("validates the mobile money phone and submits the selected network", async () => {
    const user = userEvent.setup();
    let requestBody: unknown;
    server.use(
      http.post("*/api/v2/billing/recovery", async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(pending, { status: 202 });
      }),
    );
    mountRecovery();

    await selectRadixOption(
      user,
      await screen.findByLabelText("Recovery payment channel"),
      "Ghana mobile money",
    );
    const phone = screen.getByRole("textbox", {
      name: "Recovery Ghana phone number",
    });
    fireEvent.change(phone, { target: { value: "123" } });
    await user.click(
      screen.getByRole("button", { name: /request recovery approval/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /same 10-digit ghana phone number/i,
    );

    await selectRadixOption(
      user,
      screen.getByLabelText("Recovery mobile money network"),
      "Telecel",
    );
    fireEvent.change(phone, { target: { value: "0241234567" } });
    await user.click(
      screen.getByRole("button", { name: /request recovery approval/i }),
    );

    await vi.waitFor(() => {
      expect(requestBody).toMatchObject({
        methodKind: "mobile_money",
        provider: "telecel",
        phoneNumber: "0241234567",
        expectedTotalAmount: 249,
        expectedCurrency: "GHS",
      });
    });
  });

  it("blocks collection when discovery finds an unfinished recovery attempt", async () => {
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...locked,
          status: "PastDue",
          outstandingAmount: null,
          nextRenewalAmount: 249,
          graceExpiresAt: "2026-10-15T12:00:00Z",
        }),
      ),
      http.get("*/api/v2/billing/payment-intents", () =>
        HttpResponse.json([
          {
            intentId,
            purpose: "Recovery",
            status: "unknown",
            amount: 249,
            currency: "GHS",
            createdAt: "2026-10-01T12:00:00Z",
            settledAt: null,
          },
        ]),
      ),
    );

    mountRecovery();

    expect(
      await screen.findByText(/unfinished recovery payment was found/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/paid actions remain available until/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /recover with saved card/i }),
    ).toBeDisabled();
  });

  it("confirms a restored payment without exposing the recovery form for an active subscription", async () => {
    sessionStorage.setItem(
      billingRecoveryStorageKey(ownerSession),
      JSON.stringify({
        key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        methodKind: "card",
        intentId,
        status: "pending",
      }),
    );
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({ ...locked, status: "Active" }),
      ),
      http.get("*/api/v2/billing/payment-intents/:id", () =>
        HttpResponse.json({ ...pending, status: "succeeded" }),
      ),
    );

    mountRecovery();

    expect(
      await screen.findByText(/current subscription is Active/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Billing recovery" })).toBeNull();
    await vi.waitFor(() => {
      expect(
        sessionStorage.getItem(billingRecoveryStorageKey(ownerSession)),
      ).toBeNull();
    });
  });

  it("replays an older mobile money action with current price and network defaults", async () => {
    const user = userEvent.setup();
    let requestBody: unknown;
    sessionStorage.setItem(
      billingRecoveryStorageKey(ownerSession),
      JSON.stringify({
        key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        methodKind: "mobile_money",
      }),
    );
    server.use(
      http.post("*/api/v2/billing/recovery", async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(pending, { status: 202 });
      }),
    );

    mountRecovery();

    fireEvent.change(
      await screen.findByRole("textbox", { name: "Recovery Ghana phone number" }),
      { target: { value: "0241234567" } },
    );
    await user.click(
      screen.getByRole("button", { name: /request recovery approval/i }),
    );

    await vi.waitFor(() => {
      expect(requestBody).toMatchObject({
        methodKind: "mobile_money",
        provider: "mtn",
        phoneNumber: "0241234567",
        expectedTotalAmount: 249,
        expectedCurrency: "GHS",
      });
    });
  });

  it("shows a billing problem when subscription details cannot be loaded", async () => {
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(
          {
            status: 503,
            title: "Billing unavailable",
            detail: "Try again later.",
          },
          { status: 503 },
        ),
      ),
    );

    mountRecovery();

    expect(await screen.findByRole("alert")).toHaveTextContent(/billing unavailable/i);
    expect(screen.queryByRole("region", { name: "Billing recovery" })).toBeNull();
  });

  it("does not read account recovery state for an anonymous session", () => {
    const manager = new SessionManager({ origin: "http://localhost" });
    sessionStorage.setItem("billing-recovery:anonymous", "{broken");
    sessionStorage.setItem(
      billingRecoveryStorageKey(ownerSession),
      JSON.stringify({
        ...pending,
        key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        methodKind: "card",
      }),
    );
    render(
      <SessionProvider manager={manager}>
        <QueryClientProvider
          client={
            new QueryClient({
              defaultOptions: { queries: { retry: false } },
            })
          }
        >
          <RecoveryPanel />
        </QueryClientProvider>
      </SessionProvider>,
    );

    expect(screen.queryByRole("region", { name: "Billing recovery" })).toBeNull();
    expect(
      sessionStorage.getItem(billingRecoveryStorageKey(ownerSession)),
    ).not.toBeNull();
  });

  it.each(["cancelled", "superseded"])(
    "shows a terminal %s request and requires reviewing the current balance",
    async (outcome) => {
      const user = userEvent.setup();
      server.use(
        http.post("*/api/v2/billing/recovery", () =>
          HttpResponse.json({ ...pending, status: outcome }, { status: 202 }),
        ),
        http.get("*/api/v2/billing/payment-intents/:id", () =>
          HttpResponse.json({ ...pending, status: outcome, pollAfterSeconds: 0 }),
        ),
      );
      mountRecovery();
      await user.click(
        await screen.findByRole("button", { name: /recover with saved card/i }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(/no longer active/i);
      expect(
        screen.getByRole("button", { name: /review current recovery price/i }),
      ).toBeInTheDocument();
    },
  );
});
