import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../shared/test/msw/server";
import { ownerSessionRecord, renderWithProviders } from "../../shared/test/render";
import { sessionManager } from "../../shared/auth/session-manager";
import { ReportSchedulesPanel } from "./schedules/schedules-panel";
import { NotificationPreferences } from "../notifications/preferences/preferences-form";

describe("reporting and notification journey recovery", () => {
  it("restores report schedule edits for the same user and clears them after saving", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    sessionManager.setSession(ownerSessionRecord);
    const schedules: Array<Record<string, unknown>> = [];
    server.use(
      http.get("*/api/v1/reports/schedules", () =>
        HttpResponse.json({ items: schedules, totalCount: schedules.length }),
      ),
      http.post("*/api/v1/reports/schedules", async ({ request }) => {
        const item = {
          id: "d1111111-1111-4111-8111-111111111111",
          ...((await request.json()) as Record<string, unknown>),
          nextRunAt: "2026-12-06T00:00:00Z",
          isActive: true,
          version: 1,
        };
        schedules.push(item);
        return HttpResponse.json(item, { status: 201 });
      }),
    );
    const first = renderWithProviders(<ReportSchedulesPanel />);
    const recipients = await screen.findByLabelText(/recipients/i);
    await user.clear(recipients);
    await user.type(recipients, "manager@example.gh");
    first.unmount();

    renderWithProviders(<ReportSchedulesPanel />);
    expect(
      await screen.findByText(/recovered your unsaved schedule edits/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/recipients/i)).toHaveValue("manager@example.gh");
    await user.click(screen.getByRole("button", { name: /create schedule/i }));
    await screen.findByText(/schedule saved/i);
    expect(Object.values(sessionStorage).join(" ")).not.toContain("manager@example.gh");
  });

  it("restores notification preference edits without storing unrelated fields", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    sessionManager.setSession(ownerSessionRecord);
    server.use(
      http.get("*/api/v1/notification-preferences", () =>
        HttpResponse.json([
          { type: 0, channel: 0, isEnabled: true, threshold: 5 },
          { type: 0, channel: 1, isEnabled: false, threshold: 5 },
        ]),
      ),
    );
    const first = renderWithProviders(<NotificationPreferences />);
    const email = await screen.findByLabelText(/^lowstock email$/i);
    await user.click(email);
    first.unmount();
    renderWithProviders(<NotificationPreferences />);
    expect(
      await screen.findByText(/recovered your unsaved notification preferences/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^lowstock email$/i)).toBeChecked();
    expect(Object.values(sessionStorage).join(" ")).not.toMatch(
      /token|password|secret/i,
    );
  });
});
