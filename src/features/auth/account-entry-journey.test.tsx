import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PricingPage } from "../marketing/pricing/pricing-page";
import { billingPlansFixture } from "../../../tests/fixtures/billing-plans";
import {
  registerTenantResult,
  twoFactorRequiredProblem,
} from "../../../tests/fixtures/provider/us1";
import { server } from "../../shared/test/msw/server";
import { renderWithProviders } from "../../shared/test/render";
import { renderWithRouter } from "../../shared/test/render-router";
import { LoginForm } from "./login-form";
import { RegistrationForm } from "./registration-form";
import { AcceptInvitationForm } from "../staff/invitations/accept-invitation-form";

describe("public account-entry continuity", () => {
  it("keeps the selected published plan and billing cycle on the registration link", async () => {
    const user = userEvent.setup();
    renderWithRouter(<PricingPage plans={billingPlansFixture} />);

    await user.click(screen.getByRole("button", { name: /annual/i }));
    const standardCard = screen
      .getAllByRole("article")
      .find((card) => card.textContent.includes("Standard"));
    const standardTrial = standardCard
      ? within(standardCard).getByRole("link", { name: /start free trial/i })
      : undefined;

    expect(standardTrial).toBeDefined();
    const target = new URL(
      standardTrial?.getAttribute("href") ?? "/register",
      window.location.origin,
    );
    expect(target.pathname).toBe("/register");
    expect(target.searchParams.get("plan")).toBe("plan-standard");
    expect(target.searchParams.get("cycle")).toBe("annual");
  });

  it("explains that a saved pricing intent is reviewed after the trial begins", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/auth/register", () =>
        HttpResponse.json(registerTenantResult, { status: 201 }),
      ),
    );
    renderWithProviders(
      <RegistrationForm hasPlanIntent onRegistered={() => undefined} />,
      { session: null },
    );

    await user.type(screen.getByLabelText(/email/i), "owner@kwame.gh");
    await user.type(screen.getByLabelText(/password/i), "Str0ng-Passphrase!");
    await user.type(screen.getByLabelText(/business name/i), "Kwame Provisions");
    await user.click(screen.getByRole("button", { name: /create business/i }));

    expect(
      await screen.findByText(/pricing selection is saved for review after setup/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/does not charge you/i)).toBeInTheDocument();
  });

  it("retains only the safe internal return target across a two-factor retry", async () => {
    const user = userEvent.setup();
    let requestCount = 0;
    server.use(
      http.post("*/api/v1/auth/login", async ({ request }) => {
        requestCount += 1;
        if (requestCount === 1) {
          return HttpResponse.json(twoFactorRequiredProblem, {
            status: 423,
            headers: { "Content-Type": "application/problem+json" },
          });
        }
        const body = (await request.json()) as { twoFactorCode?: string };
        expect(body.twoFactorCode).toBe("123456");
        return HttpResponse.json(
          { title: "Invalid authentication code", status: 401 },
          { status: 401, headers: { "Content-Type": "application/problem+json" } },
        );
      }),
    );

    renderWithRouter(
      <LoginForm
        returnUrl={`${window.location.origin}/auth/google-callback?redirect=%2Fpos%3FshiftId%3Dsafe`}
        onSignedIn={() => undefined}
      />,
      { session: null },
    );

    await user.type(screen.getByLabelText(/email/i), "owner@kwame.gh");
    await user.type(screen.getByLabelText(/password/i), "correct-secret-value");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));
    const code = await screen.findByLabelText(/authentication code/i);
    await user.type(code, "123456");
    await user.click(screen.getByRole("button", { name: /verify and sign in/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /authentication code was not accepted/i,
    );
    expect(code).toHaveValue("123456");
    expect(screen.queryByText(/correct-secret-value|123456/)).toBeNull();
    const google = screen.getByRole("link", { name: /continue with google/i });
    const providerUrl = new URL(
      google.getAttribute("href") ?? "",
      window.location.origin,
    );
    const callback = new URL(providerUrl.searchParams.get("returnUrl") ?? "");
    expect(callback.searchParams.get("redirect")).toBe("/pos?shiftId=safe");
    await waitFor(() => {
      expect(requestCount).toBe(2);
    });
  });

  it("does not reveal whether a login email exists", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/auth/login", () =>
        HttpResponse.json(
          {
            title: "No account found",
            detail: "No user exists for owner@kwame.gh",
            status: 401,
          },
          { status: 401, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    renderWithProviders(<LoginForm onSignedIn={() => undefined} />, { session: null });

    await user.type(screen.getByLabelText(/email/i), "owner@kwame.gh");
    await user.type(screen.getByLabelText(/password/i), "wrong-password");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/email or password is incorrect/i);
    expect(alert).not.toHaveTextContent(/no account found|no user exists/i);
  });

  it("explains an expired invitation and offers a supported owner contact action", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/users/invitations/:userId/accept", () =>
        HttpResponse.json(
          { title: "Invitation expired", status: 410 },
          { status: 410, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    renderWithProviders(
      <AcceptInvitationForm userId="staff-1" token="invite-secret" />,
      { session: null },
    );

    await user.type(screen.getByLabelText(/choose password/i), "New-Secret123!");
    await user.click(screen.getByRole("button", { name: /accept invitation/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/invitation expired/i);
    expect(
      screen.getByText(/ask the business owner to send a new invitation/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to sign in/i })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(screen.getByLabelText(/choose password/i)).toHaveValue("New-Secret123!");
    expect(document.body).not.toHaveTextContent("invite-secret");
    expect(Object.values(sessionStorage).join("\n")).not.toContain("invite-secret");
  });
});
