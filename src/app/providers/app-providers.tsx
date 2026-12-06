import { useQueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useMemo, type ReactNode } from "react";
import { SessionProvider, useSession } from "../../shared/auth/session-context";
import type { SessionManager } from "../../shared/auth/session-manager";
import { lockRegisterAuth } from "../../shared/auth/register-auth-store";
import { lockRememberedRegisterPartition } from "../../shared/db/register-partition-lock";
import { resetActiveLocation } from "../../shared/location/active-location-store";
import { clearPosLocationGuard } from "../../features/pos/pos-location-guard-store";
import { TooltipProvider } from "../../shared/ui/tooltip";
import { PwaProvider } from "./pwa-provider";
import { AppQueryProvider } from "./query-provider";
import { TelemetryProvider } from "./telemetry-provider";
import { SubscriptionGateProvider } from "./subscription-gate";
import { OfflineE2eBridgeInstaller } from "../../shared/test/offline-e2e-bridge";
import { createAppRouter } from "../router";
import { SessionDraftStore } from "../../shared/forms/session-draft-store";
import { clearMutationHandlesForIdentity } from "../../shared/api/client/operation-recovery";
import { clearBillingRecoveryForIdentity } from "../../shared/auth/billing-recovery-storage";
import { discardUnsavedWorkForIdentity } from "../../shared/forms/unsaved-work-store";

function GlobalAnnouncer() {
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" id="app-announcer" />
  );
}

function QueryScopeTeardown() {
  const client = useQueryClient();
  const { manager } = useSession();
  useEffect(() => {
    let previousIdentity = manager.getSnapshot();
    return manager.subscribe((event) => {
      const currentIdentity = manager.getSnapshot();
      const identityEnded =
        previousIdentity &&
        (!currentIdentity ||
          previousIdentity.userId !== currentIdentity.userId ||
          previousIdentity.tenantId !== currentIdentity.tenantId);
      if (identityEnded && previousIdentity) {
        const identity = {
          userId: previousIdentity.userId,
          tenantId: previousIdentity.tenantId,
        };
        discardUnsavedWorkForIdentity(identity);
        try {
          const storage = window.sessionStorage;
          new SessionDraftStore(storage).clearIdentityScope(identity);
          clearAdministrationDrafts(storage, identity);
          clearMutationHandlesForIdentity(identity, storage);
          clearBillingRecoveryForIdentity(identity, storage);
        } catch {
          // Authentication teardown must not be blocked by browser storage policy.
        }
      }
      previousIdentity = currentIdentity;
      if (event.lockRegister) {
        void lockRegisterAuth({ persistPartition: true });
        clearPosLocationGuard();
      }
      if (event.type === "restore") {
        // Reload drops in-memory register credentials; fail closed for upload until PIN.
        void lockRememberedRegisterPartition();
        clearPosLocationGuard();
      }
      if (event.clearCache) {
        resetActiveLocation();
        void client.cancelQueries();
        client.removeQueries();
      }
    });
  }, [client, manager]);
  return null;
}

function clearAdministrationDrafts(
  storage: Storage,
  identity: { userId: string; tenantId: string },
): void {
  const scope = `${identity.tenantId}:${identity.userId}`;
  const prefixes = [
    "staffInvitation",
    "staffAccess",
    "businessProfile",
    "receiptTemplate",
  ].map((kind) => `${kind}:${scope}`);
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && prefixes.some((prefix) => key.startsWith(prefix))) keys.push(key);
  }
  keys.forEach((key) => {
    storage.removeItem(key);
  });
}

function RoutedApp() {
  const { session, manager } = useSession();
  const queryClient = useQueryClient();
  // One router instance for the life of the app: recreating it on every session change
  // would throw away the current location. Signing in or out re-runs the guards through
  // an invalidation with the fresh context instead.
  const router = useMemo(
    () => createAppRouter({ session: null, sessionManager: manager, queryClient }),
    [manager, queryClient],
  );

  useEffect(() => {
    void router.invalidate();
  }, [router, session]);

  return (
    <RouterProvider
      router={router}
      context={{ session, sessionManager: manager, queryClient }}
    />
  );
}

export function AppProviders({
  children,
  manager,
}: {
  children?: ReactNode;
  /** Tests inject a manager so each case starts from a known session lifecycle. */
  manager?: SessionManager;
}) {
  return (
    <TelemetryProvider>
      <SessionProvider {...(manager ? { manager } : {})}>
        <AppQueryProvider>
          <QueryScopeTeardown />
          <PwaProvider>
            <SubscriptionGateProvider>
              <TooltipProvider>
                <OfflineE2eBridgeInstaller />
                <GlobalAnnouncer />
                {children ?? <RoutedApp />}
              </TooltipProvider>
            </SubscriptionGateProvider>
          </PwaProvider>
        </AppQueryProvider>
      </SessionProvider>
    </TelemetryProvider>
  );
}
