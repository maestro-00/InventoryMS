import {
  FORM_DRAFT_ALLOWLISTS,
  sanitizeFormDraft,
  type FormDraftKind,
  type FormDraftValues,
} from "./form-draft-registry";

export const SESSION_DRAFT_SCHEMA_VERSION = 1;

export interface DraftScope {
  userId: string;
  tenantId: string;
  locationId: string;
}

export interface DraftIdentity {
  formKind: FormDraftKind;
  recordId: string;
  locationId: string;
}

export interface StoredSessionDraft {
  schemaVersion: number;
  scope: DraftScope;
  identity: DraftIdentity;
  baseVersion?: string;
  savedAt: string;
  values: FormDraftValues;
}

export type DraftUnavailableReason = "denied" | "quota";
export type DraftSaveResult =
  { status: "saved" } | { status: "unavailable"; reason: DraftUnavailableReason };
export type DraftLoadResult =
  | { status: "restored"; draft: StoredSessionDraft }
  | { status: "stale"; draft: StoredSessionDraft }
  | { status: "missing" }
  | { status: "unsupported-schema" }
  | { status: "unavailable"; reason: DraftUnavailableReason };

export interface SaveDraftInput {
  scope: DraftScope;
  identity: DraftIdentity;
  baseVersion?: string;
  values: unknown;
}

const draftMemoryCache = new Map<string, StoredSessionDraft>();

function safeErrorReason(error: unknown): DraftUnavailableReason {
  return error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
    ? "quota"
    : "denied";
}

function scopeKey(scope: DraftScope): string {
  return [scope.userId, scope.tenantId, scope.locationId]
    .map(encodeURIComponent)
    .join(":");
}

function isDraft(value: unknown): value is StoredSessionDraft {
  if (typeof value !== "object" || value === null) return false;
  const draft = value as Partial<StoredSessionDraft>;
  return (
    draft.schemaVersion === SESSION_DRAFT_SCHEMA_VERSION &&
    typeof draft.scope?.userId === "string" &&
    typeof draft.scope.tenantId === "string" &&
    typeof draft.scope.locationId === "string" &&
    typeof draft.identity?.formKind === "string" &&
    Object.prototype.hasOwnProperty.call(
      FORM_DRAFT_ALLOWLISTS,
      draft.identity.formKind,
    ) &&
    typeof draft.identity.recordId === "string" &&
    typeof draft.identity.locationId === "string" &&
    typeof draft.values === "object" &&
    !Array.isArray(draft.values)
  );
}

export class SessionDraftStore {
  constructor(private readonly storage: Storage) {}

  storageKey(scope: DraftScope, identity: DraftIdentity): string {
    return `inventoryms.form-draft.v${String(SESSION_DRAFT_SCHEMA_VERSION)}:${scopeKey(scope)}:${identity.formKind}:${encodeURIComponent(identity.recordId)}:${encodeURIComponent(identity.locationId)}`;
  }

  save(input: SaveDraftInput): DraftSaveResult {
    if (input.scope.locationId !== input.identity.locationId) {
      throw new Error("A form draft cannot be saved under a different location.");
    }
    const cleanValues: FormDraftValues = sanitizeFormDraft(
      input.identity.formKind,
      input.values,
    );
    const draft: StoredSessionDraft = {
      schemaVersion: SESSION_DRAFT_SCHEMA_VERSION,
      scope: { ...input.scope },
      identity: { ...input.identity },
      ...(input.baseVersion !== undefined ? { baseVersion: input.baseVersion } : {}),
      savedAt: new Date().toISOString(),
      values: cleanValues,
    };
    const key = this.storageKey(input.scope, input.identity);
    draftMemoryCache.set(key, draft);
    try {
      this.storage.setItem(key, JSON.stringify(draft));
      return { status: "saved" };
    } catch (error) {
      return { status: "unavailable", reason: safeErrorReason(error) };
    }
  }

  load(
    scope: DraftScope,
    identity: DraftIdentity,
    options: { baseVersion?: string } = {},
  ): DraftLoadResult {
    const key = this.storageKey(scope, identity);
    let raw: string | null;
    try {
      raw = this.storage.getItem(key);
    } catch (error) {
      const memoryDraft = draftMemoryCache.get(key);
      return memoryDraft
        ? { status: "unavailable", reason: safeErrorReason(error) }
        : { status: "unavailable", reason: safeErrorReason(error) };
    }
    if (raw === null) {
      const memoryDraft = draftMemoryCache.get(key);
      if (!memoryDraft) return { status: "missing" };
      return { status: "restored", draft: memoryDraft };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { status: "missing" };
    }
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "schemaVersion" in parsed &&
      (parsed as { schemaVersion?: unknown }).schemaVersion !==
        SESSION_DRAFT_SCHEMA_VERSION
    ) {
      return { status: "unsupported-schema" };
    }
    if (!isDraft(parsed)) return { status: "missing" };
    if (
      parsed.scope.userId !== scope.userId ||
      parsed.scope.tenantId !== scope.tenantId ||
      parsed.scope.locationId !== scope.locationId ||
      parsed.identity.formKind !== identity.formKind ||
      parsed.identity.recordId !== identity.recordId ||
      parsed.identity.locationId !== identity.locationId
    ) {
      return { status: "missing" };
    }
    const safeDraft: StoredSessionDraft = {
      ...parsed,
      values: sanitizeFormDraft(parsed.identity.formKind, parsed.values),
    };
    draftMemoryCache.set(key, safeDraft);
    const stale =
      options.baseVersion !== undefined &&
      safeDraft.baseVersion !== undefined &&
      options.baseVersion !== safeDraft.baseVersion;
    return stale
      ? { status: "stale", draft: safeDraft }
      : { status: "restored", draft: safeDraft };
  }

  clear(scope: DraftScope, identity: DraftIdentity): void {
    const key = this.storageKey(scope, identity);
    draftMemoryCache.delete(key);
    try {
      this.storage.removeItem(key);
    } catch {
      // In-memory state is cleared even when browser storage is unavailable.
    }
  }

  clearScope(scope: DraftScope): void {
    const prefix = `inventoryms.form-draft.v${String(SESSION_DRAFT_SCHEMA_VERSION)}:${scopeKey(scope)}:`;
    this.clearWithPrefix(prefix);
  }

  clearIdentityScope(scope: Pick<DraftScope, "userId" | "tenantId">): void {
    const prefix = `inventoryms.form-draft.v${String(SESSION_DRAFT_SCHEMA_VERSION)}:${encodeURIComponent(scope.userId)}:${encodeURIComponent(scope.tenantId)}:`;
    this.clearWithPrefix(prefix);
  }

  private clearWithPrefix(prefix: string): void {
    for (const key of draftMemoryCache.keys()) {
      if (key.startsWith(prefix)) draftMemoryCache.delete(key);
    }
    try {
      const matching: string[] = [];
      for (let index = 0; index < this.storage.length; index += 1) {
        const key = this.storage.key(index);
        if (key?.startsWith(prefix)) matching.push(key);
      }
      for (const key of matching) this.storage.removeItem(key);
    } catch {
      // Scope teardown must not prevent sign-out when storage is denied.
    }
  }
}
