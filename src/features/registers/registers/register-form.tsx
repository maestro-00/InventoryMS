import { useMutation } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { REGISTER_STEP } from "../../onboarding/completion";
import { useMarkOnboardingStep } from "../../onboarding/mark-onboarding-step";
import {
  createRegister,
  registerInputSchema,
  type RegisterRecord,
} from "./api/registers-api";

export function RegisterForm({
  locationId,
  onCreated,
  hasExistingRegisters = false,
}: {
  locationId: string;
  onCreated: (register: RegisterRecord) => void;
  hasExistingRegisters?: boolean;
}) {
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const markOnboardingStep = useMarkOnboardingStep();
  const { session } = useSession();
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const identity = useMemo(
    () => ({ formKind: "register" as const, recordId: "new-register", locationId }),
    [locationId],
  );
  const draft = useSessionFormDraft({
    scope,
    identity,
    ready: Boolean(
      session &&
      locationId &&
      (!session.locationScope.length ||
        session.locationScope.includes("*") ||
        session.locationScope.includes(locationId)),
    ),
  });
  const [name, setName] = useState(
    draft.values?.locationId === locationId && typeof draft.values.name === "string"
      ? draft.values.name
      : "",
  );

  const mutation = useMutation({
    mutationFn: createRegister,
    onSuccess: (register) => {
      draft.clear();
      markOnboardingStep(REGISTER_STEP);
      onCreated(register);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const parsed = registerInputSchema.safeParse({ locationId, name });
    if (!parsed.success) {
      setClientErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setClientErrors([]);
    mutation.mutate(parsed.data);
  }

  const problem = toProblem(mutation.error);

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <p>
        {hasExistingRegisters
          ? "Add another till for this location. Each register can open its own shift."
          : "A register is the till you sell from. Create the first one for this location."}
      </p>
      {clientErrors.length > 0 ? (
        <ProblemSummary
          key={clientErrors.join("|")}
          messages={clientErrors}
          title="Check the register name"
        />
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered your unsaved till details.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard saved till details
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}

      <TextField
        label="Register name"
        required
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          draft.save({ name: event.target.value, locationId });
        }}
      />
      <Button
        type="submit"
        disabled={mutation.isPending}
        aria-busy={mutation.isPending}
      >
        Create register
      </Button>
    </form>
  );
}
