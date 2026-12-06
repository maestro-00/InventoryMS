import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { sanitizeFormDraft, type FormDraftValues } from "./form-draft-registry";
import { useUnsavedWorkGuard } from "./use-unsaved-work-guard";
import {
  SessionDraftStore,
  type DraftIdentity,
  type DraftSaveResult,
  type DraftScope,
} from "./session-draft-store";

export type SessionFormDraftStatus =
  | "waiting"
  | "missing"
  | "restored"
  | "stale"
  | "saved"
  | "unavailable"
  | "unsupported-schema";

export interface UseSessionFormDraftOptions {
  scope: DraftScope;
  identity: DraftIdentity;
  baseVersion?: string;
  /** True only after current identity, access, location and record-version reads have completed. */
  ready: boolean;
  store?: SessionDraftStore;
}

export interface SessionFormDraftState {
  status: SessionFormDraftStatus;
  values: FormDraftValues | null;
  staleValues: FormDraftValues | null;
  storageWarning: string | null;
  save: (values: unknown) => DraftSaveResult;
  clear: () => void;
  guard: (action: () => void) => void;
  dialog: ReactNode;
}

interface HookState {
  status: SessionFormDraftStatus;
  values: FormDraftValues | null;
  staleValues: FormDraftValues | null;
  storageWarning: string | null;
}

function createDefaultStore(): SessionDraftStore {
  return new SessionDraftStore(window.sessionStorage);
}

export function useSessionFormDraft(
  options: UseSessionFormDraftOptions,
): SessionFormDraftState {
  const { scope, identity, baseVersion, ready } = options;
  const store = useMemo(() => options.store ?? createDefaultStore(), [options.store]);
  const scopeKey = `${scope.userId}:${scope.tenantId}:${scope.locationId}`;
  const identityKey = `${identity.formKind}:${identity.recordId}:${identity.locationId}`;
  const stateKey = `${scopeKey}:${identityKey}:${baseVersion ?? "no-version"}:${String(ready)}`;
  const loadedState = useMemo<HookState>(() => {
    if (!ready)
      return {
        status: "waiting",
        values: null,
        staleValues: null,
        storageWarning: null,
      };
    const loaded = store.load(
      scope,
      identity,
      baseVersion !== undefined ? { baseVersion } : {},
    );
    if (loaded.status === "restored") {
      return {
        status: "restored",
        values: loaded.draft.values,
        staleValues: null,
        storageWarning: null,
      };
    }
    if (loaded.status === "stale") {
      return {
        status: "stale",
        values: null,
        staleValues: loaded.draft.values,
        storageWarning:
          "This record changed. Reload and review the saved values before continuing.",
      };
    }
    if (loaded.status === "unavailable") {
      return {
        status: "unavailable",
        values: null,
        staleValues: null,
        storageWarning:
          "Browser storage is unavailable; reload recovery is unavailable for this form.",
      };
    }
    return {
      status: loaded.status,
      values: null,
      staleValues: null,
      storageWarning: null,
    };
  }, [store, ready, baseVersion, scope, identity]);
  const [savedState, setSavedState] = useState<{
    key: string;
    value: HookState;
  } | null>(null);
  const current = savedState?.key === stateKey ? savedState.value : loadedState;

  const save = useCallback(
    (nextValues: unknown): DraftSaveResult => {
      if (!ready) return { status: "unavailable", reason: "denied" };
      const safeValues = sanitizeFormDraft(
        identity.formKind,
        nextValues,
      ) as FormDraftValues;
      const result = store.save({
        scope,
        identity,
        ...(baseVersion !== undefined ? { baseVersion } : {}),
        values: safeValues,
      });
      setSavedState({
        key: stateKey,
        value: {
          status: result.status === "saved" ? "saved" : "unavailable",
          values: safeValues,
          staleValues: null,
          storageWarning:
            result.status === "unavailable"
              ? "Browser storage is unavailable; reload recovery is unavailable for this form."
              : null,
        },
      });
      return result;
    },
    [store, ready, scope, identity, baseVersion, stateKey],
  );

  const clear = useCallback(() => {
    store.clear(scope, identity);
    setSavedState({
      key: stateKey,
      value: {
        status: "missing",
        values: null,
        staleValues: null,
        storageWarning: null,
      },
    });
  }, [store, scope, identity, stateKey]);

  const unsavedGuard = useUnsavedWorkGuard({
    isDirty: Boolean(current.values || current.staleValues),
    locationId: identity.locationId,
    userId: scope.userId,
    tenantId: scope.tenantId,
    onDiscard: clear,
  });

  return { ...current, save, clear, ...unsavedGuard };
}
