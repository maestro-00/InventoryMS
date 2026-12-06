import { createFileRoute } from "@tanstack/react-router";
import { OnboardingChecklist } from "../../features/onboarding/onboarding-checklist";
import { SampleDataActions } from "../../features/onboarding/sample-data-actions";
import { TrialSummary } from "../../features/onboarding/trial-summary";
import { parseAccountEntryIntent } from "../../shared/auth/redirect-target";

export const Route = createFileRoute("/_authenticated/onboarding")({
  validateSearch: (search: Record<string, unknown>) => parseAccountEntryIntent(search),
  component: OnboardingPage,
});

function OnboardingPage() {
  const intent = Route.useSearch();
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold">Set up your business</h1>
      {intent.plan && intent.cycle ? (
        <p role="status">
          Your pricing selection is saved for review after setup. No payment is due now.
        </p>
      ) : null}
      <OnboardingChecklist />
      <TrialSummary />
      <SampleDataActions />
    </div>
  );
}
