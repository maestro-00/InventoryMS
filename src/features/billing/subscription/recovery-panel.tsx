import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  startRecovery,
  useBillingSubscription,
  usePaymentIntentDiscovery,
  usePaymentIntentStatus,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { uuidSchema } from "../../../shared/api/client/boundary-schema";
import { useSession } from "../../../shared/auth/session-context";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { formatUtcDateTime } from "../../../shared/utils/date-time";
import {
  billingPaymentIntentStorageKey,
  billingRecoveryStorageKey,
  clearReconciledLegacyBillingRecovery,
  migrateLegacyBillingRecovery,
} from "../../../shared/auth/billing-recovery-storage";

const actionSchema = z.object({
  key: uuidSchema,
  methodKind: z.enum(["card", "mobile_money"]),
  provider: z.string().optional(),
  expectedTotalAmount: z.number().optional(),
  expectedCurrency: z.literal("GHS").optional(),
  intentId: uuidSchema.optional(),
  status: z.string().optional(),
});
type RecoveryAction = z.infer<typeof actionSchema>;

function restore(key: string): RecoveryAction | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const result = actionSchema.safeParse(value);
    return result.success
      ? { ...result.data, ...(result.data.intentId ? { status: "pending" } : {}) }
      : null;
  } catch {
    return null;
  }
}

function checkoutUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (url.hostname === "paystack.com" || url.hostname.endsWith(".paystack.com"))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function RecoveryPanel() {
  const { session } = useSession();
  const scope = session ? { tenantId: session.tenantId, userId: session.userId } : null;
  const storageKey = scope
    ? billingRecoveryStorageKey(scope)
    : "billing-recovery:anonymous";
  const intentKey = scope
    ? billingPaymentIntentStorageKey(scope)
    : "billing-payment-intent";
  return (
    <ScopedRecoveryPanel
      key={storageKey}
      scope={scope}
      storageKey={storageKey}
      intentKey={intentKey}
    />
  );
}

function ScopedRecoveryPanel({
  storageKey,
  intentKey,
  scope,
}: {
  storageKey: string;
  intentKey: string;
  scope: { tenantId: string; userId: string } | null;
}) {
  const [legacyMigration] = useState(() =>
    scope
      ? migrateLegacyBillingRecovery(scope)
      : { intentId: null, unresolvedLegacy: false },
  );
  const legacyIntentId = legacyMigration.intentId;
  const [stored, setStored] = useState(() => ({
    scope: storageKey,
    action: restore(storageKey),
  }));
  const action = stored.scope === storageKey ? stored.action : restore(storageKey);
  const [channel, setChannel] = useState<"card" | "mobile_money">("card");
  const [network, setNetwork] = useState("mtn");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const subscription = useBillingSubscription();
  const client = useQueryClient();
  const recovery = useMutation({
    mutationKey: ["billing-recovery", storageKey],
    mutationFn: ({
      input,
      key,
    }: {
      input: Parameters<typeof startRecovery>[0];
      key: string;
    }) => startRecovery(input, key),
  });
  const localIntentId = action?.intentId ?? legacyIntentId;
  const discovery = usePaymentIntentDiscovery({ enabled: !localIntentId });
  const ledgerRecovery = discovery.data?.find(
    (item) =>
      item.purpose === "Recovery" &&
      ["pending", "awaiting_approval", "unknown"].includes(item.status),
  );
  const statusIntentId = localIntentId ?? ledgerRecovery?.intentId ?? null;
  const status = usePaymentIntentStatus(statusIntentId);
  const outcome = status.data?.status ?? action?.status;
  const failed = outcome === "failed";
  const ended = outcome === "cancelled" || outcome === "superseded";
  const succeeded = outcome === "succeeded";
  const pending =
    legacyMigration.unresolvedLegacy ||
    Boolean(statusIntentId && !failed && !succeeded && !ended);
  const confirmed = useRef<string | null>(null);
  useEffect(() => {
    if (!statusIntentId || (!failed && !succeeded && !ended)) return;
    sessionStorage.removeItem(storageKey);
    if (sessionStorage.getItem(intentKey) === statusIntentId)
      sessionStorage.removeItem(intentKey);
    if (scope) clearReconciledLegacyBillingRecovery(scope, statusIntentId);
    if (succeeded && confirmed.current !== statusIntentId) {
      confirmed.current = statusIntentId;
      void client.invalidateQueries({
        predicate: (q) =>
          ["billing-subscription", "billing-methods", "billing-invoices"].includes(
            String(q.queryKey[4]),
          ),
      });
    }
  }, [statusIntentId, failed, succeeded, ended, storageKey, intentKey, client, scope]);
  const problem = toProblem(
    subscription.error ?? recovery.error ?? status.error ?? discovery.error,
  );
  if (
    subscription.data &&
    subscription.data.status !== "PastDue" &&
    subscription.data.status !== "ReadOnly"
  )
    return succeeded ? (
      <p role="status">
        Payment confirmed. Your current subscription is {subscription.data.status}.
      </p>
    ) : null;
  if (!subscription.data) return problem ? <ProblemSummary problem={problem} /> : null;
  const amount = subscription.data.outstandingAmount;
  const savedCard = subscription.data.methodSummary?.kind.toLowerCase() === "card";
  const lockedAction = action && !failed && !succeeded && !ended;
  const methodKind = lockedAction ? action.methodKind : channel;
  const provider = lockedAction ? (action.provider ?? network) : network;
  const priceChanged =
    problem?.extensions.code === "billing_recovery_quote_changed" && !action?.intentId;
  const authorizationUrl = status.data?.authorizationUrl;
  const safeCheckout = checkoutUrl(authorizationUrl ?? undefined);
  const invalidCheckout = Boolean(authorizationUrl && !safeCheckout);
  function persist(scope: string, next: RecoveryAction) {
    sessionStorage.setItem(scope, JSON.stringify(next));
    setStored((previous) =>
      previous.scope === scope ? { scope, action: next } : previous,
    );
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    if (pending || succeeded || ended || amount == null || amount <= 0) return;
    if (methodKind === "mobile_money" && !/^0\d{9}$/.test(phone)) {
      setMessage(
        "Enter the same 10-digit Ghana phone number when retrying an uncertain payment.",
      );
      return;
    }
    const next: RecoveryAction = lockedAction
      ? action
      : {
          key: crypto.randomUUID(),
          methodKind,
          expectedTotalAmount: amount,
          expectedCurrency: "GHS",
          ...(methodKind === "mobile_money" ? { provider } : {}),
        };
    const scope = storageKey;
    try {
      // Save identity before collection so an uncertain request can be replayed after reopening billing.
      persist(scope, next);
      const result = await recovery.mutateAsync({
        key: next.key,
        input: {
          methodKind: next.methodKind,
          ...(next.methodKind === "mobile_money"
            ? { provider: next.provider ?? provider, phoneNumber: phone }
            : {}),
          expectedTotalAmount: next.expectedTotalAmount ?? amount,
          expectedCurrency: next.expectedCurrency ?? "GHS",
        },
      });
      persist(scope, {
        ...next,
        intentId: result.intentId,
        status: result.status,
      });
    } catch {
      // Keep the same owner action identity until a definitive provider outcome is available.
    }
  }
  return (
    <section
      id="billing-recovery"
      aria-label="Billing recovery"
      className="flex flex-col gap-3 rounded-lg border border-amber-700 bg-amber-50 p-4"
    >
      <h2>Recover billing</h2>
      <p>
        Outstanding balance:{" "}
        {amount == null
          ? "Unavailable"
          : formatGhanaMoney(String(amount), "GHS")}
        .
      </p>
      <p>
        {subscription.data.status === "PastDue" && subscription.data.graceExpiresAt
          ? `Paid actions remain available until ${formatUtcDateTime(subscription.data.graceExpiresAt)}.`
          : amount === 0
            ? "There is no payable balance for the current period. Contact support if paid actions remain locked."
            : "Paid actions are locked until the current period is recovered."}
      </p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {priceChanged || ended ? (
        <Button
          type="button"
          onClick={() => {
            sessionStorage.removeItem(storageKey);
            setStored({ scope: storageKey, action: null });
            recovery.reset();
            setMessage(null);
            void client.invalidateQueries({
              predicate: (q) => q.queryKey[4] === "billing-subscription",
            });
          }}
        >
          Review current recovery price
        </Button>
      ) : null}
      {message ? <p role="alert">{message}</p> : null}
      {invalidCheckout ? (
        <p role="alert">
          The provider returned an invalid checkout address. Check payment status or
          contact support before retrying.
        </p>
      ) : null}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <SelectField
          label="Recovery payment channel"
          value={methodKind}
          disabled={Boolean(lockedAction) || succeeded}
          options={[
            { value: "card", label: savedCard ? "Saved card" : "Card checkout" },
            { value: "mobile_money", label: "Ghana mobile money" },
          ]}
          onChange={(event) => {
            setChannel(event.target.value as "card" | "mobile_money");
          }}
        />
        {methodKind === "mobile_money" ? (
          <>
            <p>Approve a new mobile money prompt for this recovery payment.</p>
            <SelectField
              label="Recovery mobile money network"
              value={provider}
              disabled={Boolean(lockedAction) || succeeded}
              options={[
                { value: "mtn", label: "MTN" },
                { value: "telecel", label: "Telecel" },
                { value: "airteltigo", label: "AirtelTigo" },
              ]}
              onChange={(event) => {
                setNetwork(event.target.value);
              }}
            />
            <TextField
              label="Recovery Ghana phone number"
              value={phone}
              type="tel"
              inputMode="tel"
              required
              disabled={pending || succeeded}
              onChange={(event) => {
                setPhone(event.target.value);
              }}
            />
          </>
        ) : savedCard ? (
          <p>
            Use {subscription.data.methodSummary?.maskedIdentifier}. Your access changes
            after confirmed payment.
          </p>
        ) : (
          <p>Enter card details only on Paystack's secure checkout.</p>
        )}
        <Button
          type="submit"
          disabled={
            recovery.isPending ||
            subscription.isFetching ||
            pending ||
            succeeded ||
            ended ||
            priceChanged ||
            amount == null ||
            amount <= 0
          }
        >
          {recovery.isPending
            ? "Starting recovery…"
            : lockedAction && !action.intentId && recovery.isError
              ? "Check same payment"
              : methodKind === "mobile_money"
                ? "Request recovery approval"
                : savedCard
                  ? "Recover with saved card"
                  : "Pay with card"}
        </Button>
      </form>
      {pending ? (
        <p role="status">
          {ledgerRecovery
            ? `An unfinished recovery payment was found (${formatGhanaMoney(String(ledgerRecovery.amount), ledgerRecovery.currency)}). Checking the same attempt; do not start another payment.`
            : legacyMigration.unresolvedLegacy
              ? "An older recovery request has no status reference yet. Do not start another payment until the existing attempt is reconciled."
              : "Waiting for payment confirmation. Reopening billing checks the same payment."}
        </p>
      ) : null}
      {safeCheckout && pending ? (
        <Button asChild>
          <a href={safeCheckout} referrerPolicy="no-referrer">
            Continue to secure checkout
          </a>
        </Button>
      ) : null}
      {succeeded ? (
        <p role="status">Payment confirmed. Refreshing your current subscription.</p>
      ) : null}
      {ended ? (
        <p role="alert">
          This recovery request is no longer active. Review the current balance before
          starting a new payment.
        </p>
      ) : null}
      {failed ? (
        <p role="alert">
          Payment failed. You can repair the method and start a new recovery payment.
        </p>
      ) : null}
    </section>
  );
}
