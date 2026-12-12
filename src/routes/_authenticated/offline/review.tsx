import { useEffect } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RejectedSaleReview } from "../../../features/offline-sync/rejected-sale-review/rejected-sale-review";
import { StockConflictReview } from "../../../features/offline-sync/stock-conflict-review/stock-conflict-review";
import { OfflineStatusPanel } from "../../../features/offline-sync/offline-status";
import { loadOfflineStatus } from "../../../features/offline-sync/offline-status";
import { setPendingSaleCount } from "../../../features/offline-sync/pending-sale-count-store";
import { useOnlineStatus } from "../../../shared/hooks/use-online-status";
import { usePwa } from "../../../app/providers/pwa-provider";
import { useSession } from "../../../shared/auth/session-context";
import { getRegisterAuthState } from "../../../shared/auth/register-auth-store";
import { fetchRegisters } from "../../../features/registers/registers/api/registers-api";
import { useActiveLocationId } from "../../../shared/location/use-active-location";

export const Route = createFileRoute("/_authenticated/offline/review")({
  component: OfflineReviewPage,
});

function OfflineReviewPage() {
  const session = useSession();
  const pwa = usePwa();
  const isOnline = useOnlineStatus();
  const locationId = useActiveLocationId();
  const registers = useQuery({
    queryKey: ["registers", locationId],
    queryFn: () => fetchRegisters(locationId),
    enabled: locationId !== "",
  });
  const auth = getRegisterAuthState();
  const unlockedRegisterId =
    auth.unlocked && auth.registerId
      ? registers.data?.find((register) => register.id === auth.registerId)?.id
      : undefined;
  const registerId = unlockedRegisterId ?? registers.data?.[0]?.id ?? null;
  const canManage =
    session.session?.role === "Owner" ||
    session.session?.role === "Administrator" ||
    session.session?.role === "Manager";

  const tenantId = session.session?.tenantId;
  const offlineStatus = useQuery({
    queryKey: ["offline", "status", session.session?.tenantId, registerId],
    queryFn:
      tenantId && registerId
        ? () =>
            loadOfflineStatus({
              tenantId,
              registerId,
              hasActiveShift: auth.unlocked && auth.registerId === registerId,
              deadline: auth.registerId === registerId ? auth.deadline : null,
              liveOnlyDisabled: !isOnline,
            })
        : skipToken,
  });
  useEffect(() => {
    if (offlineStatus.data) setPendingSaleCount(offlineStatus.data.pendingCount);
  }, [offlineStatus.data]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-4">
      <h1>Offline review</h1>
      {session.recoveryNotice ? <p role="status">{session.recoveryNotice}</p> : null}
      <OfflineStatusPanel
        pendingCount={offlineStatus.data?.pendingCount ?? 0}
        deadline={offlineStatus.data?.authorizationExpiresAt ?? null}
        liveOnlyDisabled={!isOnline}
        updateWaiting={pwa.waiting}
        onApplyUpdate={pwa.applyUpdate}
        preparedAt={offlineStatus.data?.preparedAt ?? null}
        authorizationExpiresAt={offlineStatus.data?.authorizationExpiresAt ?? null}
        deadlinePassed={offlineStatus.data?.deadlinePassed ?? false}
        partitionLocked={offlineStatus.data?.partitionLocked ?? false}
        connectivity={isOnline ? "online" : "offline"}
        syncStates={offlineStatus.data?.syncStates ?? []}
      />
      <StockConflictReview />
      <RejectedSaleReview canManage={canManage} />
    </main>
  );
}
