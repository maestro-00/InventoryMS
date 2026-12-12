import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { ownerSessionRecord, renderWithProviders } from "../test/render";
import { server } from "../test/msw/server";
import { selectRadixOption, waitForRadixSelectOptions } from "../test/select-radix";
import {
  clearPosLocationGuard,
  setPosCartActive,
} from "../../features/pos/pos-location-guard-store";
import {
  discardAllUnsavedWork,
  registerUnsavedWork,
} from "../forms/unsaved-work-store";
import { getActiveLocationId, resetActiveLocation } from "./active-location-store";
import { LocationSwitcher } from "./use-active-location";

const locationA = "11111111-1111-4111-8111-111111111111";
const locationB = "22222222-2222-4222-8222-222222222222";

function useLocationResponse(locations: { id: string; name: string }[]) {
  server.use(
    http.get("*/api/v1/locations", () =>
      HttpResponse.json(
        locations.map((location) => ({
          ...location,
          address: null,
          kind: "Shop",
          isActive: true,
        })),
      ),
    ),
  );
}

function multiLocationSession() {
  return {
    ...ownerSessionRecord,
    locationScope: [locationA, locationB],
  };
}

afterEach(() => {
  cleanup();
  resetActiveLocation();
  sessionStorage.clear();
  clearPosLocationGuard();
  discardAllUnsavedWork();
});

describe("location switcher", () => {
  it("shows a clear empty state when no locations are available", async () => {
    useLocationResponse([]);
    renderWithProviders(<LocationSwitcher />);

    expect(await screen.findByText("No location")).toBeInTheDocument();
  });

  it("shows the single scoped location without rendering a switch control", async () => {
    useLocationResponse([{ id: locationA, name: "Front shop" }]);
    renderWithProviders(<LocationSwitcher />, {
      session: { ...ownerSessionRecord, locationScope: [locationA] },
    });

    expect(await screen.findByText("Front shop")).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Switch location" }),
    ).not.toBeInTheDocument();
  });

  it("does not show location choices when the session is unavailable", async () => {
    useLocationResponse([{ id: locationA, name: "Front shop" }]);
    renderWithProviders(<LocationSwitcher />, { session: null });

    expect(await screen.findByText("No location")).toBeInTheDocument();
  });

  it("switches between scoped locations without exposing out-of-scope locations", async () => {
    const user = userEvent.setup();
    useLocationResponse([
      { id: locationA, name: "Front shop" },
      { id: locationB, name: "Warehouse" },
      { id: "33333333-3333-4333-8333-333333333333", name: "Restricted" },
    ]);
    renderWithProviders(<LocationSwitcher />, { session: multiLocationSession() });

    const combobox = await screen.findByRole("combobox", { name: "Switch location" });
    await waitForRadixSelectOptions(combobox, "Warehouse");
    await waitFor(() => {
      expect(getActiveLocationId()).toBe(locationA);
    });
    await selectRadixOption(user, combobox, "Warehouse");
    await user.click(combobox);
    expect(
      screen.queryByRole("option", { name: "Restricted" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    expect(combobox).toHaveTextContent("Warehouse");
  });

  it("requires confirmation before switching away from a dirty location", async () => {
    const user = userEvent.setup();
    let discarded = false;
    useLocationResponse([
      { id: locationA, name: "Front shop" },
      { id: locationB, name: "Warehouse" },
    ]);
    const unregister = registerUnsavedWork({
      id: "dirty-location-form",
      locationId: locationA,
      isDirty: () => !discarded,
      discard: () => {
        discarded = true;
      },
    });
    renderWithProviders(<LocationSwitcher />, { session: multiLocationSession() });

    const combobox = await screen.findByRole("combobox", { name: "Switch location" });
    await waitForRadixSelectOptions(combobox, "Warehouse");
    await waitFor(() => {
      expect(getActiveLocationId()).toBe(locationA);
    });
    await selectRadixOption(user, combobox, "Warehouse");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(/unsaved form changes/i);
    await user.click(
      screen.getByRole("button", { name: /discard changes and switch/i }),
    );

    expect(discarded).toBe(true);
    expect(combobox).toHaveTextContent("Warehouse");
    unregister();
  });

  it("keeps the active location when a prepared cart switch is cancelled", async () => {
    const user = userEvent.setup();
    const onBlockedSwitch = vi.fn();
    useLocationResponse([
      { id: locationA, name: "Front shop" },
      { id: locationB, name: "Warehouse" },
    ]);
    setPosCartActive(true);
    renderWithProviders(<LocationSwitcher onBlockedSwitch={onBlockedSwitch} />, {
      session: multiLocationSession(),
    });

    const combobox = await screen.findByRole("combobox", { name: "Switch location" });
    await waitForRadixSelectOptions(combobox, "Warehouse");
    await waitFor(() => {
      expect(getActiveLocationId()).toBe(locationA);
    });
    await selectRadixOption(user, combobox, "Warehouse");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(/active cart will be cleared/i);
    await user.click(screen.getByRole("button", { name: /stay here/i }));

    expect(onBlockedSwitch).toHaveBeenCalledOnce();
    expect(getActiveLocationId()).toBe(locationA);
  });
});
