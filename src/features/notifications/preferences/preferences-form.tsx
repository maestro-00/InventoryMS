import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  fetchNotificationPreferences,
  updateNotificationPreferences,
} from "../../reports/api/reports-api";
import {
  notificationChannelName,
  notificationTypeName,
  notificationTypeNames,
} from "../../reports/api/notification-enums";
import { Button } from "../../../shared/ui/button";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";

const preferenceRowsSchema = z.array(
  z.object({
    type: z
      .number()
      .int()
      .min(0)
      .max(notificationTypeNames.length - 1),
    channel: z.number().int().min(0).max(3),
    isEnabled: z.boolean(),
    threshold: z.string().optional(),
  }),
);
type PreferenceRow = z.infer<typeof preferenceRowsSchema>[number];

function rowsFromServer(
  data: Array<{
    type: number;
    channel: number;
    isEnabled: boolean;
    threshold?: string | null | undefined;
  }>,
): PreferenceRow[] {
  if (data.length) {
    return data.map((row) => {
      const next: PreferenceRow = {
        type: row.type,
        channel: row.channel,
        isEnabled: row.isEnabled,
      };
      if (row.threshold != null) next.threshold = row.threshold;
      return next;
    });
  }
  return notificationTypeNames.flatMap((_, type) =>
    [0, 1, 2, 3].map((channel) => {
      const next: PreferenceRow = {
        type,
        channel,
        isEnabled: channel === 0,
      };
      if (type === 0) next.threshold = "5";
      return next;
    }),
  );
}

export function NotificationPreferences() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["notification-preferences"],
    queryFn: fetchNotificationPreferences,
  });
  const session = sessionManager.getSnapshot();
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: "",
    }),
    [session?.userId, session?.tenantId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "notificationPreferences" as const,
      recordId: "current-user-preferences",
      locationId: "",
    }),
    [],
  );
  const preferenceDraft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ready: Boolean(session),
  });

  const matrixScope = JSON.stringify([session?.userId, session?.tenantId]);
  const [matrixEdit, setMatrixEdit] = useState<{
    scope: string;
    rows: PreferenceRow[];
  } | null>(null);
  const restored = preferenceRowsSchema.safeParse(preferenceDraft.values?.matrix);
  const baseMatrix = restored.success
    ? restored.data
    : query.data
      ? rowsFromServer(query.data)
      : [];

  const matrix = matrixEdit?.scope === matrixScope ? matrixEdit.rows : baseMatrix;
  function editMatrix(input: { matrix: PreferenceRow[] }) {
    setMatrixEdit({ scope: matrixScope, rows: input.matrix });
    preferenceDraft.save(input);
  }

  const save = useMutation({
    mutationFn: () =>
      updateNotificationPreferences(
        matrix.map((row) => ({
          type: row.type,
          channel: row.channel,
          isEnabled: row.isEnabled,
          ...(row.threshold ? { threshold: Number(row.threshold) } : {}),
        })),
      ),
    onSuccess: async () => {
      preferenceDraft.clear();
      setMatrixEdit(null);
      await queryClient.invalidateQueries({ queryKey: ["notification-preferences"] });
    },
  });

  const problem = toProblem(query.error ?? save.error);

  return (
    <section aria-label="Notification preferences" className="space-y-4">
      <h2>Preferences</h2>
      <p>
        Cycle 1 persists the Push preference flag only; InventoryX owns push delivery.
      </p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {preferenceDraft.status === "restored" && restored.success ? (
        <p role="status">
          Recovered your unsaved notification preferences. Review them before saving.
        </p>
      ) : null}
      {preferenceDraft.storageWarning ? (
        <p role="alert">{preferenceDraft.storageWarning}</p>
      ) : null}
      <table>
        <caption>Channel matrix</caption>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Channel</th>
            <th scope="col">Enabled</th>
            <th scope="col">Threshold</th>
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, index) => (
            <tr key={`${String(row.type)}-${String(row.channel)}`}>
              <td>{notificationTypeName(row.type)}</td>
              <td>{notificationChannelName(row.channel)}</td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${notificationTypeName(row.type)} ${notificationChannelName(row.channel)}`}
                  checked={row.isEnabled}
                  onChange={(event) => {
                    editMatrix({
                      matrix: matrix.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, isEnabled: event.target.checked }
                          : item,
                      ),
                    });
                  }}
                />
              </td>
              <td>
                <input
                  aria-label={`${notificationTypeName(row.type)} ${notificationChannelName(row.channel)} threshold`}
                  value={row.threshold ?? ""}
                  onChange={(event) => {
                    editMatrix({
                      matrix: matrix.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, threshold: event.target.value }
                          : item,
                      ),
                    });
                  }}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button
        type="button"
        onClick={() => {
          save.mutate();
        }}
        disabled={save.isPending}
      >
        Save preferences
      </Button>
      {save.isSuccess ? <p role="status">Preferences saved.</p> : null}
    </section>
  );
}
