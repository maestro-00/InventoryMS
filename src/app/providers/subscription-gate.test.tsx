import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, ownerSessionRecord } from "../../shared/test/render";
import { server } from "../../shared/test/msw/server";
import { SubscriptionBanner, SubscriptionGateProvider } from "./subscription-gate";

const subscriptionBody = {
  id: "11111111-1111-4111-8111-111111111111",
  plan: "Professional",
  status: "Active",
  billingCycle: "Monthly",
  currentPeriodStart: "2026-08-01T00:00:00Z",
  currentPeriodEnd: "2026-08-15T00:00:00Z",
  trialEndsAt: null,
  usage: [{ metric: "salesThisMonth", current: 2, limit: 500 }],
  canPerformPaidMutations: true,
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

function renderBanner(session = ownerSessionRecord) {
  return renderWithProviders(
    <SubscriptionGateProvider>
      <SubscriptionBanner />
    </SubscriptionGateProvider>,
    { session },
  );
}

describe("subscription banner", () => {
  it("stays out of the way for an active owner subscription", async () => {
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json(subscriptionBody),
      ),
    );

    renderBanner();

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("explains a grace-period payment failure and falls back when no deadline is supplied", async () => {
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          status: "PastDue",
          canPerformPaidMutations: true,
          graceExpiresAt: null,
        }),
      ),
    );

    renderBanner();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "paid actions remain available during grace until the deadline",
    );
    expect(screen.getByRole("link", { name: "Recover billing" })).toHaveAttribute(
      "href",
      "/settings/billing",
    );
  });

  it("explains read-only access and keeps billing recovery reachable", async () => {
    server.use(
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          ...subscriptionBody,
          status: "ReadOnly",
          canPerformPaidMutations: false,
        }),
      ),
    );

    renderBanner();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Subscription is read-only",
    );
    expect(screen.getByRole("link", { name: "Manage billing" })).toBeInTheDocument();
  });

  it("does not show an owner subscription banner to another role", () => {
    renderBanner({ ...ownerSessionRecord, role: "Clerk" });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
