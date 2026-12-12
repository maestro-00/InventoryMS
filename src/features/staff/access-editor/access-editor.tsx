import { z } from "zod";
import { useEffect, useState } from "react";
import type { StaffUser } from "../api/staff-api";
import { Button } from "../../../shared/ui/button";
import { SelectField } from "../../../shared/ui/forms/form-field";
import { useSession } from "../../../shared/auth/session-context";

const accessDraftSchema = z
  .object({
    roleId: z.string().optional(),
    locationScope: z.string().optional(),
  })
  .nullable();

function readAccessDraft(key: string) {
  return accessDraftSchema.parse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
}

export function AccessEditor({
  user,
  roles,
  locations,
  allowAllLocations,
  pending,
  onSave,
}: {
  user: StaffUser;
  roles: Array<{ id: string; name: string; permissions?: string | null | undefined }>;
  locations: Array<{ id: string; name: string }>;
  allowAllLocations: boolean;
  pending: boolean;
  onSave: (input: {
    roleId: string;
    locationScope: string;
    etag?: string | null | undefined;
  }) => Promise<void>;
}) {
  const { session } = useSession();
  const draftKey = `staffAccess:${session?.tenantId ?? "anonymous"}:${session?.userId ?? "anonymous"}:${user.id}`;
  const [recovered, setRecovered] = useState(() => {
    try {
      return readAccessDraft(draftKey) !== null;
    } catch {
      return false;
    }
  });
  const [roleId, setRoleId] = useState(() => {
    try {
      return readAccessDraft(draftKey)?.roleId ?? user.roleId ?? "";
    } catch {
      return user.roleId ?? "";
    }
  });
  const [locationScope, setLocationScope] = useState(() => {
    try {
      const savedScope = readAccessDraft(draftKey)?.locationScope;
      return (
        savedScope ??
        (user.locationScope === "*" && !allowAllLocations
          ? (locations[0]?.id ?? "")
          : (user.locationScope ??
            (allowAllLocations ? "*" : (locations[0]?.id ?? ""))))
      );
    } catch {
      return user.locationScope === "*" && !allowAllLocations
        ? (locations[0]?.id ?? "")
        : (user.locationScope ?? (allowAllLocations ? "*" : (locations[0]?.id ?? "")));
    }
  });
  const [review, setReview] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    sessionStorage.setItem(draftKey, JSON.stringify({ roleId, locationScope }));
  }, [draftKey, roleId, locationScope]);

  return (
    <details className="my-2 rounded-md border p-3">
      <summary className="min-h-touch cursor-pointer font-medium">
        Review access
      </summary>
      <p className="my-2 text-sm text-muted-foreground">
        Role capabilities and location access determine what this person can view and
        change. Review both before saving.
      </p>
      <div className="space-y-3">
        {recovered ? (
          <p role="status">
            Recovered your unsent access changes. Review current permissions and
            locations before saving.
          </p>
        ) : null}
        {saved ? <p role="status">Access changes saved.</p> : null}
        <SelectField
          label={`Role for ${user.email ?? "staff member"}`}
          value={roleId}
          options={roles.map((role) => ({ value: role.id, label: role.name }))}
          onChange={(event) => {
            setSaved(false);
            setRoleId(event.target.value);
          }}
        />
        <SelectField
          label={`Location scope for ${user.email ?? "staff member"}`}
          value={locationScope}
          options={[
            ...(allowAllLocations ? [{ value: "*", label: "All locations" }] : []),
            ...(user.locationScope?.includes(",")
              ? [{ value: user.locationScope, label: "Current assigned locations" }]
              : []),
            ...locations.map((location) => ({
              value: location.id,
              label: location.name,
            })),
          ]}
          onChange={(event) => {
            setSaved(false);
            setLocationScope(event.target.value);
          }}
        />
        {review ? (
          <p role="status">
            Review: {roles.find((role) => role.id === roleId)?.name ?? "No role"} · Can{" "}
            {roles
              .find((role) => role.id === roleId)
              ?.permissions?.split(",")
              .map((capability) => capabilityLabel(capability.trim()))
              .join(" · ") || "no additional actions"}{" "}
            ·{" "}
            {locationScope === "*"
              ? "All locations"
              : (locations.find((location) => location.id === locationScope)?.name ??
                "Selected location")}
          </p>
        ) : null}
        <Button
          type="button"
          disabled={pending || !roleId}
          onClick={() => {
            if (!review) {
              setReview(true);
              return;
            }
            void onSave({ roleId, locationScope, etag: user.concurrencyStamp })
              .then(() => {
                sessionStorage.removeItem(draftKey);
                setRecovered(false);
                setSaved(true);
              })
              .catch(() => {
                setReview(false);
              });
          }}
        >
          {pending ? "Saving…" : review ? "Confirm access change" : "Review change"}
        </Button>
      </div>
    </details>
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
