import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LOCATION_STEP } from "../../onboarding/completion";
import { useMarkOnboardingStep } from "../../onboarding/mark-onboarding-step";
import {
  createLocation,
  locationInputSchema,
  updateLocation,
  LOCATION_KINDS,
  type LocationInput,
  type LocationRecord,
} from "./api/locations-api";
import { useLocationsQueryKey } from "./api/location-queries";

const KIND_OPTIONS = LOCATION_KINDS.map((kind) => ({ value: kind, label: kind }));

export function LocationForm({
  onSaved,
  location,
  etag,
}: {
  onSaved: (location: LocationRecord) => void;
  location?: LocationRecord;
  etag?: string;
}) {
  const { session } = useSession();
  const activeLocationId = useActiveLocationId();
  const [name, setName] = useState(location?.name ?? "");
  const [address, setAddress] = useState(location?.address ?? "");
  const [kind, setKind] = useState<string>(location?.kind ?? "Shop");
  const [clientErrors, setClientErrors] = useState<string[]>([]);

  const queryClient = useQueryClient();
  const locationsQueryKey = useLocationsQueryKey();
  const markOnboardingStep = useMarkOnboardingStep();
  const isCreate = !location;
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: activeLocationId,
    }),
    [session?.userId, session?.tenantId, activeLocationId],
  );
  const identity = useMemo(
    () => ({
      formKind: "location" as const,
      recordId: location?.id ?? "new",
      locationId: activeLocationId,
    }),
    [location?.id, activeLocationId],
  );
  const draft = useSessionFormDraft({ scope, identity, ready: Boolean(session) });
  useEffect(() => {
    if (draft.status !== "restored" || !draft.values) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (typeof draft.values.name === "string") setName(draft.values.name);
    if (typeof draft.values.address === "string") setAddress(draft.values.address);
  }, [draft.status, draft.values]);

  const mutation = useMutation({
    mutationFn: (input: LocationInput) =>
      location ? updateLocation(location.id, input, etag) : createLocation(input),
    onSuccess: (saved) => {
      draft.clear();
      void queryClient.invalidateQueries({ queryKey: locationsQueryKey });
      if (isCreate) markOnboardingStep(LOCATION_STEP);
      onSaved(saved);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const parsed = locationInputSchema.safeParse({
      name,
      address: address || undefined,
      kind,
    });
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
      {clientErrors.length > 0 ? (
        <ProblemSummary
          key={clientErrors.join("|")}
          messages={clientErrors}
          title="Check the highlighted fields"
        />
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}

      <TextField
        label="Location name"
        required
        value={name}
        error={problem?.fieldErrors["name"]?.join(" ")}
        onChange={(event) => {
          setName(event.target.value);
          draft.save({ name: event.target.value, address, locationType: kind });
        }}
      />
      <TextField
        label="Address"
        value={address}
        onChange={(event) => {
          setAddress(event.target.value);
          draft.save({ name, address: event.target.value, locationType: kind });
        }}
      />
      <SelectField
        label="Location kind"
        options={KIND_OPTIONS}
        value={kind}
        onChange={(event) => {
          setKind(event.target.value);
          draft.save({ name, address, locationType: event.target.value });
        }}
      />
      {draft.staleValues ? (
        <div role="alert" className="flex gap-2">
          This saved location form was based on older data. Review its values or discard
          it before continuing.
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (typeof draft.staleValues?.name === "string")
                setName(draft.staleValues.name);
              if (typeof draft.staleValues?.address === "string")
                setAddress(draft.staleValues.address);
              draft.clear();
            }}
          >
            Review saved values
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              draft.clear();
            }}
          >
            Discard saved values
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}

      <Button
        type="submit"
        disabled={mutation.isPending}
        aria-busy={mutation.isPending}
      >
        {mutation.isPending ? "Saving location…" : "Save location"}
      </Button>
    </form>
  );
}
