import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { RecoveryPanel } from "./invoices/invoice-history";
import { SessionProvider } from "../../shared/auth/session-context";
import { SessionManager, sessionManager } from "../../shared/auth/session-manager";
import { ownerSession } from "../../../tests/fixtures/provider/session";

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
