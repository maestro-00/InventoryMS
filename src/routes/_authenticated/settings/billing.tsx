import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BillingWorkspace } from "../../../features/billing/billing-workspace";
import {
  usePaymentIntentDiscovery,
  usePaymentIntentStatus,
} from "../../../features/billing/api/billing-queries";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { uuidSchema } from "../../../shared/api/client/boundary-schema";
import { useSession } from "../../../shared/auth/session-context";
import {
  billingPaymentIntentStorageKey,
  clearReconciledLegacyBillingRecovery,
  migrateLegacyBillingRecovery,
} from "../../../shared/auth/billing-recovery-storage";

export const Route = createFileRoute("/_authenticated/settings/billing")({
  component: BillingSettingsPage,
});

function BillingSettingsPage() {
  const { session } = useSession();
  if (session?.role !== "Owner")
    return (
      <main className="p-4">
        <h1>Billing access</h1>
        <p>Only business owners can manage billing.</p>
      </main>
    );
  return <BillingWorkspace />;
}

export function PaymentReturnStatus() {
  const { session } = useSession();
  const [legacyIntentId] = useState(() =>
    session ? migrateLegacyBillingRecovery(session).intentId : null,
  );
  const intentKey = session ? billingPaymentIntentStorageKey(session) : null;
  const [stored] = useState(() => ({
    key: intentKey,
    intentId: readStoredPaymentIntent(intentKey) ?? legacyIntentId,
  }));
  const intentId =
    stored.key === intentKey
      ? stored.intentId
      : (readStoredPaymentIntent(intentKey) ?? legacyIntentId);
  const discovery = usePaymentIntentDiscovery({ enabled: !intentId });
  const unresolved = useMemo(
    () =>
      (discovery.data ?? []).filter((item) =>
        ["pending", "awaiting_approval", "unknown"].includes(item.status),
      ),
    [discovery.data],
  );
  const [chosenIntentId, setChosenIntentId] = useState<string | null>(null);
  const activeIntentId =
    intentId ??
    (chosenIntentId && unresolved.some((item) => item.intentId === chosenIntentId)
      ? chosenIntentId
      : (unresolved[0]?.intentId ?? null));
  const status = usePaymentIntentStatus(activeIntentId);
  const queryClient = useQueryClient();
  useEffect(() => {
    const outcome = status.data?.status;
    if (
      !outcome ||
      !["succeeded", "failed", "cancelled", "superseded"].includes(outcome)
    )
      return;
    if (intentKey && readStoredPaymentIntent(intentKey) === activeIntentId)
      sessionStorage.removeItem(intentKey);
    if (session && activeIntentId)
      clearReconciledLegacyBillingRecovery(session, activeIntentId);
    if (outcome === "succeeded")
      void queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[4] === "billing-subscription" ||
          query.queryKey[4] === "billing-methods" ||
          query.queryKey[4] === "billing-invoices",
      });
  }, [status.data?.status, queryClient, intentKey, session, activeIntentId]);
  if (!activeIntentId && !discovery.isPending && !discovery.error) return null;
  const problem = toProblem(status.error);
  return (
    <section
      aria-label="Payment status"
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 className="font-semibold">Payment status</h2>
      {discovery.isPending ? (
        <p role="status">Checking for unfinished payments…</p>
      ) : null}
      {discovery.error ? <ProblemSummary problem={toProblem(discovery.error)} /> : null}
      {unresolved.length > 0 ? (
        <ul aria-label="Unfinished payment attempts" className="flex flex-col gap-2">
          {unresolved.map((item) => (
            <li key={item.intentId}>
              <button
                type="button"
                className="min-h-touch rounded-md border px-3 py-2 text-left"
                aria-pressed={activeIntentId === item.intentId}
                onClick={() => {
                  setChosenIntentId(item.intentId);
                }}
              >
                {item.purpose} · {item.amount} {item.currency} · {item.status}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}
      {!activeIntentId ? (
        <p role="status">No unresolved payment attempt was found.</p>
      ) : status.data?.status === "succeeded" ? (
        <p role="status">Payment confirmed.</p>
      ) : status.data?.status === "failed" ? (
        <p role="alert">Payment failed. Choose a plan and request a new quote.</p>
      ) : (
        <p role="status">
          Waiting for payment confirmation. Your plan will update after the provider
          confirms payment.
        </p>
      )}
    </section>
  );
}

function readStoredPaymentIntent(key: string | null): string | null {
  if (!key) return null;
  try {
    const saved = sessionStorage.getItem(key);
    return saved && uuidSchema.safeParse(saved).success ? saved : null;
  } catch {
    return null;
  }
}
