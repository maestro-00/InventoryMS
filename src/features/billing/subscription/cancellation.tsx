import { formatUtcDateTime } from "../../../shared/utils/date-time";
import { useMutation } from "@tanstack/react-query";
import {
  cancelSubscription,
  reactivateSubscription,
  useBillingSubscription,
  reverseSubscriptionChange,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { useConfirmDialog } from "../../../shared/ui/use-confirm-dialog";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";

export function CancellationPanel() {
  const { confirm, dialog } = useConfirmDialog();
  const subscription = useBillingSubscription();
  const cancel = useMutation({ mutationFn: cancelSubscription });
  const reactivate = useMutation({ mutationFn: reactivateSubscription });
  const reverse = useMutation({ mutationFn: reverseSubscriptionChange });
  const problem = toProblem(subscription.error ?? cancel.error ?? reactivate.error);

  return (
    <section aria-label="Cancellation" className="space-y-3">
      <h2>Cancel or reactivate</h2>
      {subscription.data?.purgeAt ? (
        <p>
          Retention purge is scheduled for{" "}
          {formatUtcDateTime(subscription.data.purgeAt)}. Retained data can be exported
          or reactivated; final deletion is never earlier than 90 days after paid access
          ends.
        </p>
      ) : null}
      {subscription.data?.cancelledAt && !subscription.data.purgeAt ? (
        <p role="status">
          Cancellation is recorded, but a purge date is not available yet. Your data
          remains available for export; deletion is never earlier than 90 days after
          paid access ends.
        </p>
      ) : null}
      {subscription.data?.scheduledChangeKind ? (
        <p role="status">
          Scheduled {subscription.data.scheduledChangeKind} effective{" "}
          {subscription.data.scheduledChangeEffectiveAt
            ? formatUtcDateTime(subscription.data.scheduledChangeEffectiveAt)
            : "date not available"}
          .
        </p>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={!subscription.data || cancel.isPending}
          onClick={() => {
            confirm({
              title: "Cancel subscription at period end?",
              description: subscription.data
                ? `Paid access ends ${formatUtcDateTime(subscription.data.currentPeriodEnd)}. Your data remains available for permitted export and reactivation for at least 90 days. ${subscription.data.purgeAt ? `The server currently schedules deletion for ${formatUtcDateTime(subscription.data.purgeAt)}. ` : "The server has not supplied a deletion date. "}A final warning must be accepted for delivery at least seven days before deletion; a late warning postpones it.`
                : "Loading the paid-through date. Wait for billing details before cancelling.",
              actionLabel: "Cancel subscription",
              onConfirm: () => {
                cancel.mutate();
              },
            });
          }}
        >
          Cancel subscription
        </Button>
        <Button
          type="button"
          onClick={() => {
            reactivate.mutate();
          }}
        >
          Reactivate
        </Button>
        {subscription.data?.scheduledChangeId ? (
          <Button
            type="button"
            onClick={() => {
              const changeId = subscription.data.scheduledChangeId;
              if (changeId) reverse.mutate(changeId);
            }}
          >
            Reverse scheduled change
          </Button>
        ) : null}
      </div>
      {dialog}
    </section>
  );
}
