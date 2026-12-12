import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { ChangePlanForm } from "./subscription/change-plan";
import { server } from "../../shared/test/msw/server";
import { renderWithProviders } from "../../shared/test/render";
import { billingPlansFixture } from "../../../tests/fixtures/billing-plans";

describe("single-action plan change review", () => {
  it("shows one owner review action after loading current terms and published plans", async () => {
    server.use(
      http.get("*/api/v2/billing/plans", () => HttpResponse.json(billingPlansFixture)),
      http.get("*/api/v2/billing/subscription", () =>
        HttpResponse.json({
          id: "11111111-1111-4111-8111-111111111111",
          plan: "Standard",
          status: "Active",
          billingCycle: "Monthly",
          currentPeriodStart: "2026-11-01T00:00:00Z",
          currentPeriodEnd: "2026-12-01T00:00:00Z",
          usage: [],
        }),
      ),
      http.post("*/api/v2/billing/plan-change-previews", () =>
        HttpResponse.json({
          outcome: "reviewable",
          currentPlan: "Standard",
          targetPlan: "Professional",
          currentCycle: "Monthly",
          targetCycle: "Monthly",
          effectiveAt: "2026-12-01T00:00:00Z",
          totalAmount: 30,
          blockers: [],
        }),
      ),
    );

    renderWithProviders(<ChangePlanForm />);

    expect(
      await screen.findByRole("button", { name: "Review plan change" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /preview upgrade|preview scheduled change|preview cycle switch/i,
      }),
    ).not.toBeInTheDocument();
  });
});
