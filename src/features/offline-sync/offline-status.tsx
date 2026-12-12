import { openRegisterDatabase, partitionKey } from "../../shared/db/register-database";
import { shouldDeferServiceWorkerUpdate } from "../../shared/db/storage-pressure";

const syncStateLabels = {
  pending: "Device saved · Awaiting sync",
  syncing: "Syncing with InventoryX",
  applied: "Confirmed by InventoryX",
  applied_with_conflict: "Confirmed with a stock conflict to review",
  rejected: "Rejected · Manager review required",
} as const;

type SyncStatus = keyof typeof syncStateLabels;

export async function loadOfflineStatus(input: {
  tenantId: string;
  registerId: string;
  hasActiveShift: boolean;
  deadline?: string | null;
  liveOnlyDisabled?: boolean;
}): Promise<{
  pendingCount: number;
  deferUpdate: boolean;
  deadlinePassed: boolean;
  liveOnlyDisabled: boolean;
  preparedAt: string | null;
  authorizationExpiresAt: string | null;
  partitionLocked: boolean;
  syncStates: Array<{ status: SyncStatus; label: string; count: number }>;
}> {
  const db = openRegisterDatabase(input.tenantId, input.registerId);
  try {
    const [meta, sales] = await Promise.all([
      db.meta.get(partitionKey(input.tenantId, input.registerId)),
      db.offlineSales.toArray(),
    ]);
    const pendingCount = sales.filter(
      (sale) => sale.status === "pending" || sale.status === "syncing",
    ).length;
    const deadline = input.deadline ?? meta?.readinessDeadline ?? null;
    const counts = new Map<SyncStatus, number>();
    for (const sale of sales) {
      counts.set(sale.status, (counts.get(sale.status) ?? 0) + 1);
    }
    return {
      pendingCount,
      deferUpdate: shouldDeferServiceWorkerUpdate({
        hasActiveShift: input.hasActiveShift,
        pendingOfflineSales: pendingCount,
      }),
      deadlinePassed: deadline ? Date.now() >= Date.parse(deadline) : true,
      liveOnlyDisabled: input.liveOnlyDisabled ?? true,
      preparedAt: meta?.preparedAt ?? null,
      authorizationExpiresAt: deadline,
      partitionLocked: Boolean(meta?.locked),
      syncStates: (Object.keys(syncStateLabels) as SyncStatus[])
        .filter((status) => (counts.get(status) ?? 0) > 0)
        .map((status) => ({
          status,
          label: syncStateLabels[status],
          count: counts.get(status) ?? 0,
        })),
    };
  } finally {
    db.close();
  }
}

export function OfflineStatusPanel(props: {
  pendingCount: number;
  deadline: string | null;
  liveOnlyDisabled: boolean;
  updateWaiting: boolean;
  onApplyUpdate: () => void;
  preparedAt?: string | null;
  authorizationExpiresAt?: string | null;
  deadlinePassed?: boolean;
  partitionLocked?: boolean;
  connectivity?: "online" | "offline";
  syncStates?: Array<{ status: SyncStatus; label: string; count: number }>;
}) {
  const expiresAt = props.authorizationExpiresAt ?? props.deadline;
  return (
    <section aria-label="Offline status" className="space-y-2" tabIndex={-1}>
      <h2>Offline status</h2>
      <p>{props.connectivity === "offline" ? "Offline" : "Online"}</p>
      <p>{props.pendingCount} sale(s) waiting to sync.</p>
      {props.preparedAt ? (
        <p>Last prepared: {new Date(props.preparedAt).toLocaleString()}</p>
      ) : null}
      {expiresAt ? (
        <p>Authorization expires: {new Date(expiresAt).toLocaleString()}</p>
      ) : (
        <p>This till is not prepared for offline sales.</p>
      )}
      {props.deadlinePassed ? (
        <p role="alert">
          Offline authorization has expired. Reconnect and prepare this till before
          recording another offline sale.
        </p>
      ) : null}
      {props.partitionLocked ? (
        <p role="alert">
          Till access is locked. Reauthorize this till before syncing queued sales.
        </p>
      ) : null}
      {props.liveOnlyDisabled ? (
        <p>Live-only actions are unavailable while offline.</p>
      ) : null}
      {props.syncStates && props.syncStates.length > 0 ? (
        <ul aria-label="Sale synchronization states">
          {props.syncStates.map((state) => (
            <li key={state.status}>
              {state.label}: {state.count}
            </li>
          ))}
        </ul>
      ) : null}
      {props.updateWaiting ? (
        <p>
          An app update is waiting. It stays deferred while a shift or queue is active.{" "}
          <button type="button" onClick={props.onApplyUpdate}>
            Apply update when idle
          </button>
        </p>
      ) : null}
    </section>
  );
}
