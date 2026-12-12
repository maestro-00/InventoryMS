import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../shared/test/msw/server";
import { ownerSessionRecord, renderWithProviders } from "../../shared/test/render";
import { renderWithRouter } from "../../shared/test/render-router";
import { selectRadixOption } from "../../shared/test/select-radix";
import { StaffList } from "./users/staff-list";
import { AccessEditor } from "./access-editor/access-editor";
import { BusinessSettings } from "../settings/business/business-settings";
import { ReceiptTemplateSettings } from "../pos/receipts/receipt-template";
import { RegisterPinForm } from "./register-pin/register-pin-form";
import { TwoFactorSettings } from "../settings/security/two-factor";
import { AuditLogPanel } from "./audit-log/audit-log-panel";
import { tenantProfile } from "../../../tests/fixtures/provider/us1";
import { receiptTemplate } from "../../../tests/fixtures/provider/us1";

const roleId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const locationId = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  sessionStorage.clear();
});

describe("administration recovery journey", () => {
  it("explains role capabilities and state-specific invitation actions without secrets", async () => {
    server.use(
      http.get("*/api/v1/locations", () =>
        HttpResponse.json([
          {
            id: locationId,
            name: "Main Shop",
            address: null,
            kind: "Shop",
            isActive: true,
          },
        ]),
      ),
      http.get("*/api/v1/users", () =>
        HttpResponse.json([
          {
            id: userId,
            email: "cashier@kwame.gh",
            roleId,
            locationScope: locationId,
            status: "Invited",
            isOwner: false,
            roleName: "Cashier",
            capabilities: ["Sell", "Refund"],
            allowedActions: ["revokeInvitation"],
            inviteToken: "DO_NOT_RENDER_TOKEN",
            passwordHash: "DO_NOT_RENDER_HASH",
          },
        ]),
      ),
      http.get("*/api/v1/roles", () =>
        HttpResponse.json([
          {
            id: roleId,
            name: "Cashier",
            permissions: "Sell,Refund",
            capabilities: ["Sell", "Refund"],
            maxDiscountPercent: 5,
            maxUnauthorizedRefundAmount: 20,
          },
        ]),
      ),
    );

    renderWithProviders(<StaffList />);

    expect(await screen.findByText(/invitation pending/i)).toBeInTheDocument();
    expect(screen.getAllByText(/process sales/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/handle refunds/i).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: /resend invitation/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /revoke invitation/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/DO_NOT_RENDER_TOKEN|DO_NOT_RENDER_HASH/),
    ).not.toBeInTheDocument();
  });

  it("restores an invitation draft after remount and clears it after send", async () => {
    const user = userEvent.setup();
    let sentEmail: unknown;
    const handlers = [
      http.get("*/api/v1/locations", () =>
        HttpResponse.json([
          {
            id: locationId,
            name: "Main Shop",
            address: null,
            kind: "Shop",
            isActive: true,
          },
        ]),
      ),
      http.get("*/api/v1/users", () => HttpResponse.json([])),
      http.get("*/api/v1/roles", () =>
        HttpResponse.json([
          {
            id: roleId,
            name: "Cashier",
            permissions: "Sell",
            maxDiscountPercent: 5,
            maxUnauthorizedRefundAmount: 20,
          },
        ]),
      ),
      http.post("*/api/v1/users/invitations", async ({ request }) => {
        sentEmail = await request.json();
        return HttpResponse.json({ id: userId, token: "accept-once" });
      }),
    ];
    server.use(...handlers);
    const first = renderWithProviders(<StaffList />);
    await user.type(await screen.findByLabelText(/invite email/i), "new@kwame.gh");
    await selectRadixOption(user, screen.getByLabelText(/^role$/i), roleId);
    await selectRadixOption(user, screen.getByLabelText(/location scope/i), locationId);
    first.unmount();

    server.use(...handlers);
    renderWithProviders(<StaffList />);
    expect(
      await screen.findByText(/recovered your unsent invitation/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/invite email/i)).toHaveValue("new@kwame.gh");
    await user.click(screen.getByRole("button", { name: /review invitation/i }));
    expect(screen.getByText(/selected role can process sales/i)).toBeInTheDocument();
    expect(
      screen.getByText(/review the selected role and location scope/i),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /confirm and send invitation/i }),
    );
    await waitFor(() => {
      expect(sentEmail).toMatchObject({
        email: "new@kwame.gh",
        roleId,
        locationScope: locationId,
      });
    });
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":staffInvitation:")),
    ).toBe(false);
  });

  it("restores reviewed access edits for the same user and staff record", async () => {
    const user = userEvent.setup();
    const staff = {
      id: userId,
      email: "cashier@kwame.gh",
      name: "Ama",
      roleId,
      locationScope: "*",
      status: "Active" as const,
      isOwner: false,
      roleName: "Cashier",
      capabilities: ["Sell"],
      allowedActions: ["editAccess"],
      concurrencyStamp: "staff-v1",
    };
    const first = renderWithProviders(
      <AccessEditor
        user={staff}
        roles={[
          { id: roleId, name: "Cashier" },
          { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Manager" },
        ]}
        locations={[{ id: locationId, name: "Main Shop" }]}
        allowAllLocations
        pending={false}
        onSave={() => Promise.resolve()}
      />,
    );
    await user.click(screen.getByText("Review access"));
    await selectRadixOption(
      user,
      screen.getByLabelText(/role for/i),
      "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    );
    await selectRadixOption(
      user,
      screen.getByLabelText(/location scope for/i),
      locationId,
    );
    first.unmount();

    renderWithProviders(
      <AccessEditor
        user={staff}
        roles={[
          { id: roleId, name: "Cashier" },
          { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Manager" },
        ]}
        locations={[{ id: locationId, name: "Main Shop" }]}
        allowAllLocations
        pending={false}
        onSave={() => Promise.resolve()}
      />,
    );
    await user.click(screen.getByText("Review access"));
    expect(
      await screen.findByText(/recovered your unsent access changes/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/role for/i)).toHaveTextContent("Manager");
    expect(screen.getByLabelText(/location scope for/i)).toHaveTextContent("Main Shop");
  });

  it("reviews access capabilities and clears the draft after a confirmed save", async () => {
    const user = userEvent.setup();
    const managerId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const staff = {
      id: userId,
      email: "cashier@kwame.gh",
      name: "Ama",
      roleId,
      locationScope: "*",
      status: "Active" as const,
      isOwner: false,
      roleName: "Cashier",
      capabilities: ["Sell"],
      allowedActions: ["editAccess"],
      concurrencyStamp: "staff-v1",
    };
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(
      <AccessEditor
        user={staff}
        roles={[
          { id: roleId, name: "Cashier" },
          {
            id: managerId,
            name: "Manager",
            permissions: "Sell,ApproveAdjustments",
          },
        ]}
        locations={[{ id: locationId, name: "Main Shop" }]}
        allowAllLocations
        pending={false}
        onSave={onSave}
      />,
    );

    await user.click(screen.getByText("Review access"));
    await selectRadixOption(user, screen.getByLabelText(/role for/i), managerId);
    await user.click(screen.getByRole("button", { name: /review change/i }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Review: Manager · Can process sales · approve adjustments · All locations",
    );
    await user.click(screen.getByRole("button", { name: /confirm access change/i }));
    expect(await screen.findByText(/access changes saved/i)).toBeInTheDocument();
    expect(onSave).toHaveBeenCalledWith({
      roleId: managerId,
      locationScope: "*",
      etag: "staff-v1",
    });
    expect(
      Object.keys(sessionStorage).some((key) => key.startsWith("staffAccess:")),
    ).toBe(false);
  });

  it("allows retrying a failed access save from the review step", async () => {
    const user = userEvent.setup();
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce(undefined);
    renderWithProviders(
      <AccessEditor
        user={{
          id: userId,
          email: "cashier@kwame.gh",
          roleId,
          locationScope: locationId,
          status: "Active",
          isOwner: false,
          capabilities: ["Sell"],
          allowedActions: ["editAccess"],
          concurrencyStamp: "staff-v1",
        }}
        roles={[{ id: roleId, name: "Cashier", permissions: "Sell" }]}
        locations={[{ id: locationId, name: "Main Shop" }]}
        allowAllLocations={false}
        pending={false}
        onSave={onSave}
      />,
    );

    await user.click(screen.getByText("Review access"));
    await user.click(screen.getByRole("button", { name: /review change/i }));
    await user.click(screen.getByRole("button", { name: /confirm access change/i }));
    await user.click(await screen.findByRole("button", { name: /review change/i }));
    await user.click(screen.getByRole("button", { name: /confirm access change/i }));
    expect(await screen.findByText(/access changes saved/i)).toBeInTheDocument();
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("reviews an unassigned role and preserves a multi-location staff scope", async () => {
    const user = userEvent.setup();
    const multiLocationScope = `${locationId},44444444-4444-4444-8444-444444444402`;
    renderWithProviders(
      <AccessEditor
        user={{
          id: userId,
          email: null,
          roleId: "missing-role",
          locationScope: multiLocationScope,
          status: "Active",
          isOwner: false,
          capabilities: [],
          allowedActions: ["editAccess"],
        }}
        roles={[]}
        locations={[{ id: locationId, name: "Main Shop" }]}
        allowAllLocations={false}
        pending={false}
        onSave={() => Promise.resolve()}
      />,
    );

    await user.click(screen.getByText("Review access"));
    expect(screen.getByLabelText(/role for staff member/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/location scope for staff member/i)).toHaveTextContent(
      "Current assigned locations",
    );
    await user.click(screen.getByRole("button", { name: /review change/i }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Review: No role · Can no additional actions · Selected location",
    );
  });

  it("preserves unfamiliar role capabilities and scopes in access review", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AccessEditor
        user={{
          id: userId,
          email: null,
          roleId,
          locationScope: "unlisted-location",
          status: "Active",
          isOwner: false,
          capabilities: [],
          allowedActions: ["editAccess"],
        }}
        roles={[{ id: roleId, name: "Custom role", permissions: "InventoryInsights" }]}
        locations={[]}
        allowAllLocations={false}
        pending={false}
        onSave={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await user.click(screen.getByText("Review access"));
    await user.click(screen.getByRole("button", { name: /review change/i }));

    expect(screen.getByRole("status")).toHaveTextContent(
      "Review: Custom role · Can InventoryInsights · Selected location",
    );
  });

  it.each([
    { pending: true, roleId, buttonName: /saving/i },
    { pending: false, roleId: "", buttonName: /review change/i },
  ])(
    "prevents access confirmation when the editor is unavailable: %j",
    async ({ pending, roleId: selectedRoleId, buttonName }) => {
      const user = userEvent.setup();
      renderWithProviders(
        <AccessEditor
          user={{
            id: userId,
            email: "cashier@kwame.gh",
            roleId: selectedRoleId,
            locationScope: locationId,
            status: "Active",
            isOwner: false,
            capabilities: [],
            allowedActions: ["editAccess"],
          }}
          roles={[{ id: roleId, name: "Cashier" }]}
          locations={[{ id: locationId, name: "Main Shop" }]}
          allowAllLocations={false}
          pending={pending}
          onSave={vi.fn().mockResolvedValue(undefined)}
        />,
      );

      await user.click(screen.getByText("Review access"));

      expect(screen.getByRole("button", { name: buttonName })).toBeDisabled();
    },
  );

  it.each([{ roleId: 42 }, { locationScope: { id: locationId } }])(
    "ignores malformed access draft values %j",
    async (draft) => {
      const user = userEvent.setup();
      sessionStorage.setItem(
        `staffAccess:${ownerSessionRecord.tenantId}:${ownerSessionRecord.userId}:${userId}`,
        JSON.stringify(draft),
      );
      renderWithProviders(
        <AccessEditor
          user={{
            id: userId,
            email: "cashier@kwame.gh",
            roleId,
            locationScope: locationId,
            status: "Active",
            isOwner: false,
            capabilities: ["Sell"],
            allowedActions: ["editAccess"],
          }}
          roles={[{ id: roleId, name: "Cashier" }]}
          locations={[{ id: locationId, name: "Main Shop" }]}
          allowAllLocations={false}
          pending={false}
          onSave={() => Promise.resolve()}
        />,
      );
      await user.click(screen.getByText("Review access"));
      expect(screen.getByLabelText(/role for/i)).toHaveTextContent("Cashier");
      expect(screen.getByLabelText(/location scope for/i)).toHaveTextContent(
        "Main Shop",
      );
      expect(
        screen.queryByText(/recovered your unsent access changes/i),
      ).not.toBeInTheDocument();
    },
  );

  it("restores business-profile edits and clears them after a confirmed save", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/tenant", () =>
        HttpResponse.json(tenantProfile, { headers: { ETag: 'W/"tenant-1"' } }),
      ),
      http.patch("*/api/v1/tenant", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            ...tenantProfile,
            ...body,
            onboardingChecklist: tenantProfile.onboardingChecklist,
          },
          { headers: { ETag: 'W/"tenant-2"' } },
        );
      }),
    );
    const first = renderWithRouter(<BusinessSettings />);
    const name = await screen.findByLabelText(/business name/i);
    await user.clear(name);
    await user.type(name, "Kwame Provisions East");
    first.unmount();

    server.use(
      http.get("*/api/v1/tenant", () =>
        HttpResponse.json(tenantProfile, { headers: { ETag: 'W/"tenant-2"' } }),
      ),
      http.patch("*/api/v1/tenant", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            ...tenantProfile,
            ...body,
            onboardingChecklist: tenantProfile.onboardingChecklist,
          },
          { headers: { ETag: 'W/"tenant-2"' } },
        );
      }),
    );
    renderWithRouter(<BusinessSettings />);
    expect(
      await screen.findByText(/recovered your unsaved business settings/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/business name/i)).toHaveValue(
      "Kwame Provisions East",
    );
    await user.click(screen.getByRole("button", { name: /save business profile/i }));
    await screen.findByText(/business settings saved/i);
    expect(
      Object.keys(sessionStorage).some((key) => key.includes(":businessProfile:")),
    ).toBe(false);
  });

  it("restores receipt-template edits in the customer preview without persisting the template as saved", async () => {
    const user = userEvent.setup();
    const handlers = [
      http.get("*/api/v1/tenant/receipt-template", () =>
        HttpResponse.json(receiptTemplate, { headers: { ETag: 'W/"receipt-1"' } }),
      ),
    ];
    server.use(...handlers);
    const first = renderWithRouter(<ReceiptTemplateSettings />);
    const footer = await screen.findByLabelText(/footer message/i);
    await user.clear(footer);
    await user.type(footer, "Your receipt is your proof of purchase");
    expect(screen.getByRole("region", { name: /receipt preview/i })).toHaveTextContent(
      "Your receipt is your proof of purchase",
    );
    first.unmount();

    server.use(...handlers);
    renderWithRouter(<ReceiptTemplateSettings />);
    expect(
      await screen.findByText(/recovered your unsaved receipt settings/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /receipt preview/i })).toHaveTextContent(
      "Your receipt is your proof of purchase",
    );
    expect(screen.queryByText(/receipt template saved/i)).not.toBeInTheDocument();
  });

  it("never writes PINs, 2FA shared keys, or authenticator URIs to browser storage", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(`*/api/v1/users/${userId}/pin`, () =>
        HttpResponse.json(null, { status: 204 }),
      ),
      http.post("*/api/v1/auth/2fa/enroll", () =>
        HttpResponse.json({
          sharedKey: "SECRET_SHARED_KEY",
          authenticatorUri: "otpauth://SECRET_URI",
        }),
      ),
    );
    const pin = renderWithProviders(<RegisterPinForm userId={userId} />);
    await user.type(screen.getByLabelText(/new pin/i), "2468");
    await user.click(screen.getByRole("button", { name: /^set pin$/i }));
    await user.click(screen.getByRole("button", { name: /^set pin$/i }));
    await screen.findByText(/PIN updated/i);
    pin.unmount();
    renderWithProviders(<TwoFactorSettings />);
    await user.click(screen.getByRole("button", { name: /enroll 2fa/i }));
    await screen.findByText(/SECRET_SHARED_KEY/i);
    const storageValues = Object.values(sessionStorage).join(" ");
    expect(storageValues).not.toContain("2468");
    expect(storageValues).not.toContain("SECRET_SHARED_KEY");
    expect(storageValues).not.toContain("otpauth://SECRET_URI");
  });

  it("renders the audit actor, time, action and target without metadata secrets", async () => {
    server.use(
      http.get("*/api/v1/audit-log", () =>
        HttpResponse.json({
          items: [
            {
              id: "audit-1",
              actor: "owner@kwame.gh",
              action: "staff.access.update",
              target: "Cashier · Main Shop",
              reason: "Location assignment",
              occurredAt: "2026-12-05T10:00:00Z",
              metadata: {
                password: "DO_NOT_RENDER_SECRET",
                sharedKey: "DO_NOT_RENDER_KEY",
              },
            },
          ],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
    );
    renderWithProviders(<AuditLogPanel />);
    expect(await screen.findByText("owner@kwame.gh")).toBeInTheDocument();
    expect(screen.getByText("Staff access update")).toBeInTheDocument();
    expect(screen.getByText("Cashier · Main Shop")).toBeInTheDocument();
    expect(
      screen.queryByText(/DO_NOT_RENDER_SECRET|DO_NOT_RENDER_KEY/),
    ).not.toBeInTheDocument();
  });

  it("verifies authenticator setup and clears the one-time code and setup secret", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/auth/2fa/enroll", () =>
        HttpResponse.json({
          sharedKey: "ONCE_ONLY_KEY",
          authenticatorUri: "otpauth://once-only",
        }),
      ),
      http.post("*/api/v1/auth/2fa/verify", async ({ request }) => {
        expect(await request.json()).toEqual({ code: "123456" });
        return HttpResponse.json({ enabled: true });
      }),
    );
    renderWithProviders(<TwoFactorSettings />);
    await user.click(screen.getByRole("button", { name: /enroll 2fa/i }));
    await screen.findByText(/ONCE_ONLY_KEY/);
    await user.type(screen.getByLabelText(/authenticator code/i), "123456");
    await user.click(screen.getByRole("button", { name: /verify setup/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      /two-factor authentication is verified/i,
    );
    expect(screen.queryByText("ONCE_ONLY_KEY")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/authenticator code/i)).not.toBeInTheDocument();
  });

  it("keeps setup available and explains when an authenticator code is rejected", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/auth/2fa/enroll", () =>
        HttpResponse.json({
          sharedKey: "TEMP_KEY",
          authenticatorUri: "otpauth://temp",
        }),
      ),
      http.post("*/api/v1/auth/2fa/verify", () =>
        HttpResponse.json({ detail: "Invalid verification code." }, { status: 400 }),
      ),
    );
    renderWithProviders(<TwoFactorSettings />);
    await user.click(screen.getByRole("button", { name: /enroll 2fa/i }));
    await screen.findByText(/TEMP_KEY/);
    await user.type(screen.getByLabelText(/authenticator code/i), "000000");
    await user.click(screen.getByRole("button", { name: /verify setup/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /invalid verification code/i,
    );
    expect(screen.getByLabelText(/authenticator code/i)).toHaveValue("000000");
    expect(screen.getByText(/TEMP_KEY/)).toBeInTheDocument();
    expect(Object.values(sessionStorage).join(" ")).not.toContain("000000");
  });

  it("shows safe audit change fields without raw values", async () => {
    server.use(
      http.get("*/api/v1/audit-log", () =>
        HttpResponse.json({
          items: [
            {
              id: "audit-safe",
              actor: "owner@kwame.gh",
              action: "staff.access.update",
              targetType: "User",
              targetId: "staff-safe-id",
              changes: ["Role", "Status"],
              occurredAt: "2026-12-05T10:00:00Z",
              beforeJson: "SECRET_OLD",
              afterJson: "SECRET_NEW",
            },
          ],
          page: 1,
          pageSize: 50,
          totalCount: 1,
        }),
      ),
    );
    renderWithProviders(<AuditLogPanel />);
    expect(await screen.findByText(/Role, Status/)).toBeInTheDocument();
    expect(screen.getByText("User · staff-safe-id")).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_OLD|SECRET_NEW/)).not.toBeInTheDocument();
  });
});
