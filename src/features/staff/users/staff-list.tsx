import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import {
  fetchRoles,
  fetchStaffUsers,
  inviteStaff,
  staffScopeQueryPrefixes,
  updateStaffUser,
} from "../api/staff-api";
import { Button } from "../../../shared/ui/button";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { RegisterPinForm } from "../register-pin/register-pin-form";
import { useSession } from "../../../shared/auth/session-context";
import { useLocations } from "../../inventory/locations/api/location-queries";
import { AccessEditor } from "../access-editor/access-editor";

export function StaffList() {
  const { confirm, dialog } = useConfirmDialog();
  const { session } = useSession();
  const canManagePins = session?.role === "Owner" || session?.role === "Administrator";
  const locations = useLocations();
  const canAssignAllLocations = session?.locationScope.includes("*") ?? false;
  const permittedLocations = (locations.data ?? []).filter(
    (location) =>
      location.isActive &&
      (canAssignAllLocations || session?.locationScope.includes(location.id)),
  );
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: ["staff", "users"], queryFn: fetchStaffUsers });
  const roles = useQuery({ queryKey: ["staff", "roles"], queryFn: fetchRoles });
  const draftKey = `staffInvitation:${session?.tenantId ?? "anonymous"}:${session?.userId ?? "anonymous"}`;
  const [initialDraft] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(draftKey) ?? "null") as {
        email?: string;
        roleId?: string;
        locationScope?: string;
      } | null;
    } catch {
      return null;
    }
  });
  const [recovered, setRecovered] = useState(Boolean(initialDraft));
  const [email, setEmail] = useState(initialDraft?.email ?? "");
  const [roleId, setRoleId] = useState(initialDraft?.roleId ?? "");
  const [locationScope, setLocationScope] = useState(initialDraft?.locationScope ?? "");
  const effectiveLocationScope =
    locationScope || (canAssignAllLocations ? "" : (permittedLocations[0]?.id ?? ""));
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteReviewed, setInviteReviewed] = useState(false);

  const invite = useMutation({
    mutationFn: inviteStaff,
    onSuccess: async (result) => {
      setInviteToken(result.id ? "Invitation created." : null);
      setRecovered(false);
      setInviteReviewed(false);
      setEmail("");
      setRoleId("");
      setLocationScope("");
      sessionStorage.removeItem(draftKey);
      await queryClient.invalidateQueries({ queryKey: ["staff", "users"] });
    },
  });

  useEffect(() => {
    if (email || roleId || effectiveLocationScope)
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ email, roleId, locationScope: effectiveLocationScope }),
      );
    else sessionStorage.removeItem(draftKey);
  }, [draftKey, email, effectiveLocationScope, roleId]);

  const update = useMutation({
    mutationFn: ({
      id,
      ...input
    }: {
      id: string;
      roleId?: string;
      locationScope?: string;
      status?: string;
      etag?: string | null | undefined;
    }) => updateStaffUser(id, input),
    onSuccess: async () => {
      for (const prefix of staffScopeQueryPrefixes()) {
        await queryClient.invalidateQueries({ queryKey: [prefix] });
      }
    },
  });

  function submitInvite(event: FormEvent) {
    event.preventDefault();
    if (!inviteReviewed) {
      setInviteReviewed(true);
      return;
    }
    invite.mutate({
      email,
      ...(roleId ? { roleId } : {}),
      ...(effectiveLocationScope ? { locationScope: effectiveLocationScope } : {}),
    });
  }

  const problem = toProblem(users.error ?? roles.error ?? invite.error ?? update.error);
  const plainError =
    !problem &&
    (users.error instanceof Error
      ? users.error
      : roles.error instanceof Error
        ? roles.error
        : invite.error instanceof Error
          ? invite.error
          : update.error instanceof Error
            ? update.error
            : null);
  const roleName = (id: string | null | undefined) =>
    roles.data?.find((role) => role.id === id)?.name ?? id ?? "—";

  return (
    <section aria-label="Staff" className="space-y-4">
      <h2>Staff</h2>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {plainError ? (
        <ProblemSummary
          title="Staff data unavailable"
          messages={[plainError.message]}
        />
      ) : null}
      <form className="grid gap-3 md:grid-cols-2" onSubmit={submitInvite}>
        <TextField
          label="Invite email"
          type="email"
          required
          value={email}
          onChange={(event) => {
            setInviteToken(null);
            setInviteReviewed(false);
            setEmail(event.target.value);
          }}
        />
        {recovered ? <p role="status">Recovered your unsent invitation.</p> : null}
        <SelectField
          label="Role"
          value={roleId}
          options={[
            { value: "", label: "Select role" },
            ...(roles.data ?? []).map((role) => ({
              value: role.id,
              label: `${role.name}${
                role.permissions
                  ? ` · ${role.permissions
                      .split(",")
                      .map((capability) => capabilityLabel(capability.trim()))
                      .join(" · ")}`
                  : ""
              }`,
            })),
          ]}
          onChange={(event) => {
            setInviteToken(null);
            setInviteReviewed(false);
            setRoleId(event.target.value);
          }}
        />
        <SelectField
          label="Location scope"
          value={effectiveLocationScope}
          options={[
            ...(canAssignAllLocations
              ? [{ value: "", label: "All locations" }]
              : [
                  {
                    value: "",
                    label: locations.isPending
                      ? "Loading locations…"
                      : "Choose a permitted location",
                  },
                ]),
            ...permittedLocations.map((location) => ({
              value: location.id,
              label: location.name,
            })),
          ]}
          disabled={
            locations.isPending ||
            (!canAssignAllLocations && permittedLocations.length === 0)
          }
          onChange={(event) => {
            setInviteToken(null);
            setInviteReviewed(false);
            setLocationScope(event.target.value);
          }}
          hint={locations.isPending ? "Loading locations…" : undefined}
        />
        {roleId ? (
          <p role="status">
            Selected role can{" "}
            {roles.data
              ?.find((role) => role.id === roleId)
              ?.permissions?.split(",")
              .map((capability) => capabilityLabel(capability.trim()))
              .join(" · ") || "no additional actions"}
            .
          </p>
        ) : null}
        {inviteReviewed ? (
          <p role="status">
            Review the selected role and location scope above. The invitation creates a
            staff account using those settings.
          </p>
        ) : null}
        <Button type="submit" disabled={invite.isPending}>
          {invite.isPending
            ? "Sending…"
            : inviteReviewed
              ? "Confirm and send invitation"
              : "Review invitation"}
        </Button>
      </form>
      {inviteToken ? <p role="status">{inviteToken}</p> : null}
      <ul className="space-y-3">
        {(users.data ?? []).map((user) => (
          <li key={user.id}>
            <p>
              {user.email ?? user.id} · {user.roleName ?? roleName(user.roleId)} ·{" "}
              {user.status === "Invited" ? "Invitation pending" : user.status}
              {user.isOwner ? " · Owner" : ""}
            </p>
            <p className="text-sm text-muted-foreground">
              Scope: {user.locationScope || "all"} · Active:{" "}
              {user.status === "Active" ? "yes" : "no"}
            </p>
            {user.capabilities.length ? (
              <p>
                Can{" "}
                {user.capabilities
                  .map((capability) => capabilityLabel(capability))
                  .join(" · ")}
              </p>
            ) : null}
            {user.allowedActions.includes("editAccess") ? (
              <AccessEditor
                user={user}
                roles={roles.data ?? []}
                locations={permittedLocations}
                allowAllLocations={canAssignAllLocations}
                pending={update.isPending}
                onSave={(input) =>
                  update.mutateAsync({ id: user.id, ...input }).then(() => undefined)
                }
              />
            ) : null}
            {canManagePins && user.status === "Active" ? (
              <details className="my-2 rounded-md border p-3">
                <summary className="min-h-touch cursor-pointer font-medium">
                  Set register PIN
                </summary>
                <p className="my-2 text-sm text-muted-foreground">
                  This staff PIN works on any till they are assigned to.
                </p>
                <RegisterPinForm userId={user.id} />
              </details>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {user.allowedActions.includes("deactivate") ||
              user.allowedActions.includes("revokeInvitation") ? (
                <Button
                  type="button"
                  onClick={() => {
                    confirm({
                      title: `Deactivate ${user.email ?? "this user"}?`,
                      description: "They will no longer have access to this workspace.",
                      actionLabel: "Deactivate user",
                      onConfirm: () => {
                        update.mutate({
                          id: user.id,
                          status: "Deactivated",
                          etag: user.concurrencyStamp,
                        });
                      },
                    });
                  }}
                >
                  {user.status === "Invited" ? "Revoke invitation" : "Deactivate"}
                </Button>
              ) : null}
              {user.status === "Active" && !user.isOwner ? (
                <Button
                  type="button"
                  onClick={() => {
                    update.mutate({
                      id: user.id,
                      locationScope: "33333333-3333-4333-8333-333333333333",
                    });
                  }}
                >
                  Scope to Main Shop
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {dialog}
    </section>
  );
}

function capabilityLabel(value: string): string {
  const labels: Record<string, string> = {
    Sell: "process sales",
    Refund: "handle refunds",
    Discount: "apply discounts",
    VoidSale: "void sales",
    ViewProfit: "view profit",
    ManageStock: "manage stock",
    ManagePurchasing: "manage purchasing",
    ManagePricing: "manage pricing",
    ManageUsers: "manage staff",
    ViewReports: "view reports",
    ApproveAdjustments: "approve adjustments",
  };
  return labels[value] ?? value;
}
