import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { OfflineProvisionalReceipt } from "../pos/receipts/offline-receipt";
import { OfflineStatusPanel } from "./offline-status";

describe("offline recovery journey", () => {
  it("distinguishes device-saved work from centrally confirmed work", () => {
    render(
      <OfflineProvisionalReceipt
        clientSaleId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        registerId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
        occurredAt="2026-12-04T12:00:00.000Z"
        lines={[{ name: "Sugar", qty: "1", lineTotal: "10.00" }]}
        grandTotal="10.00"
        qrPayload="provisional"
        finalReceiptNumber="R-100"
      />,
    );

    expect(screen.getByText(/saved on this device/i)).toBeInTheDocument();
    expect(screen.getByText(/awaiting sync/i)).toBeInTheDocument();
    expect(screen.getByText(/final receipt R-100/i)).toBeInTheDocument();
    expect(screen.getByText(/provisional identity/i)).toBeInTheDocument();
  });

  it("shows preparation time, authorization expiry, and unavailable live-only actions", () => {
    const props: Parameters<typeof OfflineStatusPanel>[0] = {
      pendingCount: 1,
      deadline: "2026-12-04T13:00:00.000Z",
      liveOnlyDisabled: true,
      updateWaiting: false,
      onApplyUpdate: () => undefined,
      preparedAt: "2026-12-04T12:00:00.000Z",
      authorizationExpiresAt: "2026-12-04T13:00:00.000Z",
      connectivity: "offline",
      syncStates: [
        { status: "pending", label: "Device saved · Awaiting sync", count: 1 },
        { status: "syncing", label: "Syncing with InventoryX", count: 1 },
      ],
    };
    render(<OfflineStatusPanel {...props} />);

    expect(screen.getByText(/last prepared/i)).toBeInTheDocument();
    expect(screen.getByText(/authorization expires/i)).toBeInTheDocument();
    expect(
      screen.getByText(/live-only actions are unavailable while offline/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/device saved/i)).toBeInTheDocument();
    expect(screen.getByText(/awaiting sync/i)).toBeInTheDocument();
  });
});
