import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../shared/test/msw/server";
import { renderWithRouter } from "../../shared/test/render-router";
import { SampleDataActions } from "./sample-data-actions";
import { OnboardingChecklist } from "./onboarding-checklist";
import {
  locationRecord,
  registerRecord,
  tenantProfile,
} from "../../../tests/fixtures/provider/us1";
import { ownerSessionRecord } from "../../shared/test/render";

describe("setup continuity and sample-data safety", () => {
  it("names the first incomplete server-recorded step as the owner's next task", async () => {
    server.use(
      http.get("*/api/v1/tenant", () =>
        HttpResponse.json({
          ...tenantProfile,
          onboardingChecklist: JSON.stringify({
            businessProfile: true,
            location: true,
          }),
        }),
      ),
      http.get("*/api/v1/locations", () => HttpResponse.json([locationRecord])),
      http.get("*/api/v1/registers", () => HttpResponse.json([registerRecord])),
      http.get("*/api/v1/shifts", () => HttpResponse.json([])),
    );

    renderWithRouter(<OnboardingChecklist />);

    const nextTask = await screen.findByRole("region", { name: /your next task/i });
    expect(nextTask).toHaveTextContent(/add the first product/i);
    expect(
      within(nextTask).getByRole("link", { name: /open add the first product/i }),
    ).toHaveAttribute("href", "/catalogue/products");
  });

  it("gives a cashier one safe handoff when owner setup is the first incomplete prerequisite", async () => {
    server.use(
      http.get("*/api/v1/tenant", () =>
        HttpResponse.json({
          ...tenantProfile,
          onboardingChecklist: JSON.stringify({}),
        }),
      ),
      http.get("*/api/v1/locations", () => HttpResponse.json([locationRecord])),
      http.get("*/api/v1/registers", () => HttpResponse.json([registerRecord])),
      http.get("*/api/v1/shifts", () => HttpResponse.json([])),
    );

    renderWithRouter(<OnboardingChecklist />, {
      session: { ...ownerSessionRecord, role: "Cashier", permissions: ["Sell"] },
    });

    const nextTask = await screen.findByRole("region", { name: /your next task/i });
    expect(nextTask).toHaveTextContent(/confirm business profile/i);
    expect(nextTask).toHaveTextContent(/ask your business owner or manager/i);
    expect(within(nextTask).queryByRole("link")).toBeNull();
  });

  it("keeps a completed setup checklist visible when sample removal fails", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/tenant", () =>
        HttpResponse.json({
          ...tenantProfile,
          sampleDataLoaded: true,
          onboardingChecklist: JSON.stringify({
            businessProfile: true,
            location: true,
            product: true,
          }),
        }),
      ),
      http.get("*/api/v1/locations", () => HttpResponse.json([])),
      http.get("*/api/v1/registers", () => HttpResponse.json([])),
      http.get("*/api/v1/shifts", () => HttpResponse.json([])),
      http.delete("*/api/v1/tenant/sample-data", () =>
        HttpResponse.json(
          { title: "Sample data could not be removed", status: 503 },
          { status: 503, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );

    renderWithRouter(
      <>
        <OnboardingChecklist />
        <SampleDataActions />
      </>,
    );

    expect(await screen.findByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "3",
    );
    await user.click(
      await screen.findByRole("button", { name: /remove sample data/i }),
    );
    await user.click(screen.getByRole("button", { name: /yes, remove sample data/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /sample data could not be removed/i,
    );
    expect(
      screen.getByText(/sample records are deleted and real records are kept/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /yes, remove sample data/i }),
    ).toBeEnabled();
  });
});
