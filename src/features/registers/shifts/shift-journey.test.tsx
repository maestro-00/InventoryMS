import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../../shared/test/msw/server";
import { renderWithProviders } from "../../../shared/test/render";
import { SessionDraftStore } from "../../../shared/forms/session-draft-store";
import { ownerSessionRecord } from "../../../shared/test/render";
import { selectRadixOption } from "../../../shared/test/select-radix";
import * as us1 from "../../../../tests/fixtures/provider/us1";
import { OpenShift } from "./open-shift";
import { CashMovementForm } from "./cash-movement";
import { CloseShiftForm } from "./close-shift";
import type { RegisterRecord, ShiftRecord } from "../registers/api/registers-api";

const shiftId = "11111111-1111-4111-8111-111111111111";
const register: RegisterRecord = {
  id: us1.REGISTER_ID,
  locationId: us1.LOCATION_ID,
  name: "Counter 1",
  isActive: true,
};
const openShiftRecord: ShiftRecord = {
  id: shiftId,
  registerId: register.id,
  openedBy: "owner@kwame.gh",
  openedAt: "2026-12-05T10:00:00Z",
  openingFloat: "100",
  status: "Open",
};

beforeEach(() => {
  new SessionDraftStore(sessionStorage).clearIdentityScope({
    userId: ownerSessionRecord.userId,
    tenantId: ownerSessionRecord.tenantId,
  });
  sessionStorage.clear();
});

describe("till and shift recovery journey", () => {
  it("requires a positive cash movement amount before allowing submission", () => {
    renderWithProviders(<CashMovementForm shiftId={shiftId} />);
    expect(screen.getByLabelText(/^amount/i)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: /record cash out/i })).toBeDisabled();
  });

  it("keeps opening float edits scoped to the selected register and location", async () => {
    const user = userEvent.setup();
    const second = {
      ...register,
      id: "22222222-2222-4222-8222-222222222229",
      locationId: "33333333-3333-4333-8333-333333333339",
      name: "Counter 2",
    };
    renderWithProviders(
      <OpenShift registers={[register, second]} onOpened={() => undefined} />,
      {
        session: {
          ...ownerSessionRecord,
          locationScope: [register.locationId, second.locationId],
        },
      },
    );
    await user.clear(screen.getByLabelText(/opening float/i));
    await user.type(screen.getByLabelText(/opening float/i), "100.00");
    await selectRadixOption(user, screen.getByLabelText(/^register/i), second.id);
    expect(screen.getByLabelText(/opening float/i)).toHaveValue("0.00");
    await user.clear(screen.getByLabelText(/opening float/i));
    await user.type(screen.getByLabelText(/opening float/i), "25.00");
    await selectRadixOption(user, screen.getByLabelText(/^register/i), register.id);
    expect(screen.getByLabelText(/opening float/i)).toHaveValue("100.00");
    await selectRadixOption(user, screen.getByLabelText(/^register/i), second.id);
    expect(screen.getByLabelText(/opening float/i)).toHaveValue("25.00");
  });

  it("restores an opening float after remount and clears it when the shift opens", async () => {
    const user = userEvent.setup();
    const onOpened = vi.fn();
    server.use(
      http.post(`*/api/v1/registers/${register.id}/shifts`, () =>
        HttpResponse.json(openShiftRecord),
      ),
    );

    const first = renderWithProviders(
      <OpenShift registers={[register]} onOpened={onOpened} />,
    );
    await user.clear(screen.getByLabelText(/opening float/i));
    await user.type(screen.getByLabelText(/opening float/i), "100.00");
    first.unmount();

    renderWithProviders(<OpenShift registers={[register]} onOpened={onOpened} />);
    expect(
      await screen.findByText(/recovered your unsaved shift opening/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/opening float/i)).toHaveValue("100.00");
    await user.click(screen.getByRole("button", { name: /open shift/i }));
    await waitFor(() => {
      expect(onOpened).toHaveBeenCalledWith(expect.objectContaining({ id: shiftId }));
    });
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":shiftOpening:")),
    ).toBe(false);
  });

  it("keeps cash movement fields scoped when switching shifts", async () => {
    const user = userEvent.setup();
    const secondShiftId = "11111111-1111-4111-8111-111111111119";
    const view = renderWithProviders(<CashMovementForm shiftId={shiftId} />);
    await selectRadixOption(user, screen.getByLabelText(/^direction/i), "CashIn");
    await selectRadixOption(user, screen.getByLabelText(/^reason/i), "ChangeOrder");
    await user.clear(screen.getByLabelText(/^amount/i));
    await user.type(screen.getByLabelText(/^amount/i), "25.00");
    await user.type(screen.getByLabelText(/^note/i), "First drawer change");
    view.rerender(<CashMovementForm shiftId={secondShiftId} />);
    expect(screen.getByLabelText(/^amount/i)).toHaveValue("0.00");
    expect(screen.getByLabelText(/^direction/i)).toHaveTextContent("Cash out");
    expect(screen.getByLabelText(/^note/i)).toHaveValue("");
    await user.clear(screen.getByLabelText(/^amount/i));
    await user.type(screen.getByLabelText(/^amount/i), "10.00");
    view.rerender(<CashMovementForm shiftId={shiftId} />);
    expect(screen.getByLabelText(/^amount/i)).toHaveValue("25.00");
    expect(screen.getByLabelText(/^direction/i)).toHaveTextContent("Cash in");
    expect(screen.getByLabelText(/^reason/i)).toHaveTextContent(/change/i);
    expect(screen.getByLabelText(/^note/i)).toHaveValue("First drawer change");
    view.rerender(<CashMovementForm shiftId={secondShiftId} />);
    expect(screen.getByLabelText(/^amount/i)).toHaveValue("10.00");
  });

  it("restores cash direction and amount after remount, then clears after recording", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`*/api/v1/shifts/${shiftId}/cash-movements`, () =>
        HttpResponse.json({
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          type: "CashIn",
          reason: "ChangeOrder",
          amount: 25,
        }),
      ),
    );
    const first = renderWithProviders(<CashMovementForm shiftId={shiftId} />);
    await selectRadixOption(user, screen.getByLabelText(/^direction/i), "CashIn");
    expect(screen.getByLabelText(/^direction/i)).toHaveTextContent("Cash in");
    await user.clear(screen.getByLabelText(/^amount/i));
    await user.type(screen.getByLabelText(/^amount/i), "25.00");
    const draftKey = Object.keys(sessionStorage).find((key) =>
      key.includes(":cashMovement:"),
    );
    expect(draftKey).toBeTruthy();
    if (!draftKey) throw new Error("Expected a saved cash movement draft");
    const savedDraft: unknown = JSON.parse(sessionStorage.getItem(draftKey) ?? "{}");
    expect(savedDraft).toMatchObject({ values: { direction: "CashIn" } });
    first.unmount();

    renderWithProviders(<CashMovementForm shiftId={shiftId} />);
    expect(screen.getByLabelText(/^amount/i)).toHaveValue("25.00");
    expect(screen.getByLabelText(/^direction/i)).toHaveTextContent("Cash in");
    await user.click(screen.getByRole("button", { name: /record cash in/i }));
    await waitFor(() => {
      expect(
        Object.keys(sessionStorage).some((key) => key.includes(":cashMovement:")),
      ).toBe(false);
    });
  });

  it("keeps closing counts scoped when the selected shift changes", async () => {
    const user = userEvent.setup();
    const secondShiftId = "11111111-1111-4111-8111-111111111119";
    server.use(
      http.get("*/api/v1/shifts/:id/z-report", ({ params }) =>
        HttpResponse.json({
          shiftId: params.id,
          sales: 100,
          cashTendered: 80,
          refunds: 0,
          discounts: 0,
          voids: 0,
          expectedCash: 120,
          countedCash: null,
          variance: null,
        }),
      ),
    );
    const view = renderWithProviders(<CloseShiftForm shiftId={shiftId} />);
    await user.type(screen.getByLabelText(/closing counted cash/i), "120.00");
    view.rerender(<CloseShiftForm shiftId={secondShiftId} />);
    expect(screen.getByLabelText(/closing counted cash/i)).toHaveValue("");
    await user.type(screen.getByLabelText(/closing counted cash/i), "85.00");
    view.rerender(<CloseShiftForm shiftId={shiftId} />);
    expect(screen.getByLabelText(/closing counted cash/i)).toHaveValue("120.00");
    view.rerender(<CloseShiftForm shiftId={secondShiftId} />);
    expect(screen.getByLabelText(/closing counted cash/i)).toHaveValue("85.00");
  });

  it("restores a counted close after remount and clears it after successful close", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`*/api/v1/shifts/${shiftId}/z-report`, () =>
        HttpResponse.json({
          shiftId,
          sales: 100,
          cashTendered: 80,
          refunds: 0,
          discounts: 0,
          voids: 0,
          expectedCash: 120,
          countedCash: null,
          variance: null,
        }),
      ),
      http.post(`*/api/v1/shifts/${shiftId}/close`, () =>
        HttpResponse.json({ ...openShiftRecord, status: "Closed" }),
      ),
    );
    const first = renderWithProviders(<CloseShiftForm shiftId={shiftId} />);
    await user.type(screen.getByLabelText(/closing counted cash/i), "120.00");
    first.unmount();

    renderWithProviders(<CloseShiftForm shiftId={shiftId} />);
    expect(
      await screen.findByText(/recovered your unsaved closing count/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/closing counted cash/i)).toHaveValue("120.00");
    await user.click(screen.getByRole("button", { name: /close with count/i }));
    await user.click(screen.getByRole("button", { name: /close shift/i }));
    await waitFor(() => {
      expect(
        Object.keys(sessionStorage).some((key) => key.includes(":shiftClosing:")),
      ).toBe(false);
    });
  });
});
