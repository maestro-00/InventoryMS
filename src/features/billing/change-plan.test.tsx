import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { ChangePlanForm } from "./subscription/change-plan";
import { SessionProvider } from "../../shared/auth/session-context";
import { SessionManager, sessionManager } from "../../shared/auth/session-manager";
import { ownerSession } from "../../../tests/fixtures/provider/session";
import { billingPlansFixture } from "../../../tests/fixtures/billing-plans";
import { selectRadixOption } from "../../shared/test/select-radix";

const quote = {
  quoteId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  expiresAt: "2027-01-01T00:00:00Z",
  currency: "GHS",
  baseAmount: 0,
  taxAmount: 0,
  totalAmount: 0,
  prorationCredit: 0,
  effectiveAt: "2026-12-01T00:00:00Z",
  nextRenewalAt: "2027-12-01T00:00:00Z",
  nextRenewalTotal: 0,
  exceededLimits: [],
  requiresAcknowledgement: false,
};
function mountChangePlan(currentPlan = "Professional") {
  const manager = new SessionManager({ origin: "http://localhost" });
  const session = {
    ...ownerSession,
    locationScope: [...ownerSession.locationScope],
    accessToken: "access",
    refreshToken: "refresh",
  };
  manager.setSession(session);
  sessionManager.setSession(session);
  server.use(
    http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
    http.get("*/api/v2/billing/subscription", () =>
      HttpResponse.json({
        id: "11111111-1111-4111-8111-111111111111",
        plan: currentPlan,
        status: "Active",
        billingCycle: "Annual",
        currentPeriodStart: "2025-12-01T00:00:00Z",
        currentPeriodEnd: "2026-12-01T00:00:00Z",
        usage: [],
      }),
    ),
  );
  return render(
    <SessionProvider manager={manager}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ChangePlanForm />
      </QueryClientProvider>
    </SessionProvider>,
  );
}

describe("published plan change selection", () => {
  it("discloses the current upgrade end separately from an already-paid future renewal", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v2/billing/quotes", () =>
        HttpResponse.json({
          ...quote,
          totalAmount: 0.48,
          baseAmount: 0.48,
          effectiveAt: "2026-11-28T00:00:00Z",
          upgradeEndsAt: "2026-12-01T00:00:00Z",
          nextRenewalAt: "2027-12-01T00:00:00Z",
          nextRenewalTotal: 300,
          prepaidRenewalPlan: "Standard",
          prepaidRenewalCycle: "Annual",
        }),
      ),
    );
    mountChangePlan("Standard");
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    await user.click(screen.getByRole("button", { name: /preview upgrade/i }));
    const end = await screen.findByText(/upgrade applies until/i);
    expect(end).toHaveTextContent(/2026.*UTC/);
    expect(end).toHaveTextContent(/paid Standard \(Annual\) period/i);
    expect(screen.getByText(/next charge 300 GHS/)).toHaveTextContent(/2027/);
  });

  it("offers catalogue names and current cycle without requesting an internal identifier", async () => {
    const user = userEvent.setup();
    mountChangePlan();
    const target = await screen.findByRole("combobox", { name: "Target plan" });
    expect(screen.queryByLabelText(/target plan id/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Billing cycle")).toHaveValue("Annual");
    await user.click(target);
    expect(screen.getByRole("option", { name: "Free" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Standard" })).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /business|enterprise/i }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
  });

  it("previews the selected Free downgrade with the current annual cycle", async () => {
    const user = userEvent.setup();
    let body: unknown;
    server.use(
      http.post("*/api/v2/billing/quotes", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(quote);
      }),
    );
    mountChangePlan();
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Free",
    );
    const terms = screen.getByRole("region", { name: "Selected plan terms" });
    expect(terms).toHaveTextContent(/Free/);
    expect(terms).toHaveTextContent(/300 sales per month/i);
    await user.click(screen.getByRole("button", { name: "Preview scheduled change" }));
    expect(
      await screen.findByRole("region", { name: "Change quote" }),
    ).toHaveTextContent(/charge: 0 GHS/i);
    expect(body).toMatchObject({
      targetPlanId: "plan-free",
      billingCycle: 1,
      purpose: 5,
    });
  });

  it("discards the old confirmation when the selected published plan changes", async () => {
    const user = userEvent.setup();
    server.use(http.post("*/api/v2/billing/quotes", () => HttpResponse.json(quote)));
    mountChangePlan();
    const target = await screen.findByRole("combobox", { name: "Target plan" });
    await selectRadixOption(user, target, "Free");
    await user.click(screen.getByRole("button", { name: "Preview scheduled change" }));
    await screen.findByRole("button", { name: "Confirm change" });
    await selectRadixOption(user, target, "Standard");
    expect(
      screen.queryByRole("button", { name: "Confirm change" }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Selected plan terms" })).getByText(
        /Purchasing/,
      ),
    ).toBeInTheDocument();
  });
  it("identifies the extra features of a selected upgrade", async () => {
    const user = userEvent.setup();
    mountChangePlan("Standard");
    await selectRadixOption(
      user,
      await screen.findByRole("combobox", { name: "Target plan" }),
      "Professional",
    );
    expect(screen.getByRole("region", { name: "Added features" })).toHaveTextContent(
      /Priority support/,
    );
  });
});
