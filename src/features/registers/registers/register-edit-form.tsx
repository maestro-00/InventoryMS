import { useMutation } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { updateRegister, type RegisterRecord } from "./api/registers-api";

export function RegisterEditForm({
  register,
  onUpdated,
}: {
  register: RegisterRecord;
  onUpdated?: (register: RegisterRecord) => void;
}) {
  const { session } = useSession();
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: register.locationId,
    }),
    [session?.userId, session?.tenantId, register.locationId],
  );
  const identity = useMemo(
    () => ({
      formKind: "register" as const,
      recordId: register.id,
      locationId: register.locationId,
    }),
    [register.id, register.locationId],
  );
  const draft = useSessionFormDraft({
    scope,
    identity,
    ...(register.etag ? { baseVersion: register.etag } : {}),
    ready: Boolean(
      session &&
      register.id &&
      (!session.locationScope.length ||
        session.locationScope.includes("*") ||
        session.locationScope.includes(register.locationId)),
    ),
  });
  const [name, setName] = useState(
    draft.values?.locationId === register.locationId &&
      typeof draft.values.name === "string"
      ? draft.values.name
      : register.name,
  );
  const [isActive, setIsActive] = useState(
    draft.values?.locationId === register.locationId &&
      typeof draft.values.isActive === "boolean"
      ? draft.values.isActive
      : register.isActive,
  );
  const { confirm, dialog } = useConfirmDialog();

  const mutation = useMutation({
    mutationFn: () =>
      updateRegister(
        register.id,
        {
          name: name.trim() === register.name ? undefined : name.trim(),
          isActive: isActive === register.isActive ? undefined : isActive,
        },
        register.etag,
      ),
    onSuccess: (updated) => {
      draft.clear();
      onUpdated?.(updated);
    },
  });
  const problem = toProblem(mutation.error);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isActive && register.isActive) {
      confirm({
        title: `Deactivate till "${register.name}"?`,
        description: "This till will no longer be available for new shifts.",
        actionLabel: "Deactivate till",
        onConfirm: () => {
          mutation.mutate();
        },
      });
      return;
    }
    mutation.mutate();
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-md border p-3"
      aria-label={`Edit ${register.name}`}
      onSubmit={submit}
      noValidate
    >
      <TextField
        label="Till name"
        required
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          draft.save({
            name: event.target.value,
            isActive,
            locationId: register.locationId,
          });
        }}
      />
      <label className="flex min-h-touch items-center gap-2">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(event) => {
            setIsActive(event.target.checked);
            draft.save({
              name,
              isActive: event.target.checked,
              locationId: register.locationId,
            });
          }}
        />
        Active till
      </label>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved till changes.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard saved till changes
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      {mutation.isSuccess ? (
        <p role="status" className="text-sm">
          Till updated.
        </p>
      ) : null}
      <Button type="submit" disabled={mutation.isPending}>
        Save till
      </Button>
      {dialog}
    </form>
  );
}
