import { inventoryxOrigin } from "../api/client/inventoryx-origin";
import type { SessionSnapshot } from "./access-policy";
import { sessionSnapshotSchema } from "./access-policy";
import { sessionFromTokens } from "./session-claims";

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt?: string;
}

export type SessionRecord = SessionSnapshot & SessionTokens;

export type SessionEvent =
  | { type: "set"; clearCache: boolean; lockRegister: boolean }
  | { type: "scope"; clearCache: boolean; lockRegister: boolean }
  | { type: "sign-out"; clearCache: boolean; lockRegister: boolean }
  | { type: "refresh"; clearCache: boolean; lockRegister: boolean }
  | { type: "restore"; clearCache: boolean; lockRegister: boolean };

export type SessionListener = (event: SessionEvent) => void;

/**
 * "restoring" means the app has not yet decided who is signed in, so guards must wait
 * instead of treating the empty session as a rejection.
 */
export type SessionStatus = "restoring" | "authenticated" | "anonymous";

/**
 * Readable companion to the httpOnly refresh cookie. InventoryX sets both on sign-in and
 * clears both on sign-out; the readable one tells the SPA a silent restore is worth an
 * request, so anonymous visitors never pay for a doomed refresh round trip.
 */
export const SESSION_MARKER_COOKIE = "inventoryx_session";
export const SESSION_INVALIDATION_STORAGE_KEY = "inventoryx.session-invalidation.v1";

/** Statuses that mean the refresh token itself is finished, not that the call failed. */
const REJECTED_REFRESH_STATUSES = new Set([400, 401, 403]);

function hasSessionMarker(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split(";")
    .some((entry) => entry.trim().startsWith(`${SESSION_MARKER_COOKIE}=`));
}

function clearSessionMarker(): void {
  if (typeof document === "undefined") return;
  // Match the provider's Path=/ marker. Secure is required when the page is HTTPS so the
  // browser actually drops the Secure cookie InventoryX set.
  const secure =
    typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${SESSION_MARKER_COOKIE}=; Max-Age=0; path=/${secure}`;
}

export interface SessionManagerOptions {
  origin: string;
  fetchImpl?: typeof fetch;
}

export class SessionManager {
  private readonly origin: string;
  private readonly fetchImpl: typeof fetch;
  private session: SessionRecord | null = null;
  private snapshotCache: SessionSnapshot | null = null;
  private refreshInFlight: Promise<SessionTokens> | null = null;
  private restoreInFlight: Promise<void> | null = null;
  private restored = false;
  private readonly listeners = new Set<SessionListener>();
  private stopCrossTabListener: (() => void) | null = null;

  constructor(options: SessionManagerOptions) {
    this.origin = options.origin.replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  }

  subscribe(listener: SessionListener): () => void {
    const shouldAttach = this.listeners.size === 0;
    this.listeners.add(listener);
    if (shouldAttach) this.attachCrossTabListener();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stopCrossTabListener?.();
        this.stopCrossTabListener = null;
      }
    };
  }

  getAccessToken(): string | null {
    return this.session?.accessToken ?? null;
  }

  getSnapshot(): SessionSnapshot | null {
    return this.snapshotCache;
  }

  getStatus(): SessionStatus {
    if (!this.restored) return "restoring";
    return this.session ? "authenticated" : "anonymous";
  }

  /**
   * Resolves once the app knows whether anyone is signed in. Starts the restore itself so
   * a route guard can await it without depending on a provider effect having run first.
   */
  async whenRestored(): Promise<void> {
    if (this.restored) return;
    await this.restore();
  }

  /**
   * Trades the httpOnly refresh cookie for a session so a reload, restored tab, or deep
   * link does not force a new sign-in while the tokens are still valid.
   */
  async restore(): Promise<SessionStatus> {
    if (this.restored) return this.getStatus();
    this.restoreInFlight ??= this.restoreOnce();
    await this.restoreInFlight;
    return this.getStatus();
  }

  /**
   * Settles the restore for sessions established by other means, such as registration.
   * Always emits `restore` so reload teardown (partition lock) runs even when
   * `setSession` already settled `restored` during a cookie refresh.
   */
  markRestored(): void {
    this.settleRestore();
    this.emit({ type: "restore", clearCache: false, lockRegister: false });
  }

  setSession(record: SessionRecord): void {
    const previous = this.session;
    const identityChanged =
      previous !== null &&
      (previous.userId !== record.userId || previous.tenantId !== record.tenantId);
    this.session = sessionSnapshotSchema.parse({
      ...record,
      accessToken: record.accessToken,
      refreshToken: record.refreshToken,
    }) as SessionRecord;
    this.session.accessToken = record.accessToken;
    this.session.refreshToken = record.refreshToken;
    this.syncSnapshot();
    this.settleRestore();
    // In-app user/tenant switch without sign-out must drop the prior register token.
    this.emit({
      type: "set",
      clearCache: identityChanged,
      lockRegister: identityChanged,
    });
    if (identityChanged)
      this.broadcastInvalidation({
        type: "identity-scope-change",
        userId: record.userId,
        tenantId: record.tenantId,
      });
  }

  transitionScope(
    next: Partial<Pick<SessionSnapshot, "tenantId" | "locationScope" | "registerId">>,
  ): void {
    if (!this.session) return;
    const previousRegisterId = this.session.registerId;
    const previousTenantId = this.session.tenantId;
    this.session = {
      ...this.session,
      ...next,
    };
    this.syncSnapshot();
    const registerChanged =
      next.registerId !== undefined && next.registerId !== previousRegisterId;
    this.emit({
      type: "scope",
      clearCache: true,
      // Lock only when the active till actually changes, not on first bind after PIN unlock.
      lockRegister: registerChanged,
    });
    if (previousTenantId !== this.session.tenantId) {
      this.broadcastInvalidation({
        type: "identity-scope-change",
        userId: this.session.userId,
        tenantId: this.session.tenantId,
      });
    }
  }

  /**
   * Records the unlocked till on the session snapshot without tearing down caches or
   * locking the register partition (PIN unlock already holds the wrapping key).
   */
  bindActiveRegister(registerId: string): void {
    if (!this.session) return;
    if (this.session.registerId === registerId) return;
    this.session = {
      ...this.session,
      registerId,
    };
    this.syncSnapshot();
    this.emit({ type: "scope", clearCache: false, lockRegister: false });
  }

  async refresh(): Promise<SessionTokens> {
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = this.refreshOnce();
    try {
      return await this.refreshInFlight;
    } finally {
      this.refreshInFlight = null;
    }
  }

  signOut(): void {
    this.clearLocalSession(true, true);
  }

  private clearLocalSession(broadcast: boolean, clearProviderCookies: boolean): void {
    this.session = null;
    this.snapshotCache = null;
    this.refreshInFlight = null;
    this.settleRestore();
    clearSessionMarker();
    this.emit({ type: "sign-out", clearCache: true, lockRegister: true });
    if (broadcast) this.broadcastInvalidation({ type: "sign-out" });
    if (clearProviderCookies) {
      // The httpOnly refresh cookie can only be cleared by the provider.
      void this.clearProviderCookies();
    }
  }

  private attachCrossTabListener(): void {
    if (typeof window === "undefined" || this.stopCrossTabListener) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_INVALIDATION_STORAGE_KEY || !event.newValue) return;
      let message: unknown;
      try {
        message = JSON.parse(event.newValue);
      } catch {
        return;
      }
      if (typeof message !== "object" || message === null || !("type" in message))
        return;
      const value = message as { type?: unknown; userId?: unknown; tenantId?: unknown };
      if (value.type === "sign-out") {
        this.clearLocalSession(false, false);
        return;
      }
      const current = this.snapshotCache;
      if (
        value.type === "identity-scope-change" &&
        current &&
        (current.userId !== value.userId || current.tenantId !== value.tenantId)
      ) {
        this.clearLocalSession(false, false);
      }
    };
    window.addEventListener("storage", onStorage);
    this.stopCrossTabListener = () => {
      window.removeEventListener("storage", onStorage);
    };
  }

  private broadcastInvalidation(
    message:
      | { type: "sign-out" }
      | { type: "identity-scope-change"; userId: string; tenantId: string },
  ): void {
    try {
      globalThis.localStorage.setItem(
        SESSION_INVALIDATION_STORAGE_KEY,
        JSON.stringify({ ...message, at: Date.now() }),
      );
      globalThis.localStorage.removeItem(SESSION_INVALIDATION_STORAGE_KEY);
    } catch {
      // Cross-tab cleanup is best-effort when storage is unavailable.
    }
  }

  private async clearProviderCookies(): Promise<void> {
    try {
      await this.fetchImpl(`${this.origin}/api/v1/auth/logout`, {
        method: "POST",
        headers: { Accept: "application/json" },
        credentials: "include",
      });
    } catch {
      // Local session is already gone; a failed cookie clear leaves the next restore
      // attempt to discover a rejected refresh and clear itself.
    }
  }

  private async restoreOnce(): Promise<void> {
    try {
      if (!hasSessionMarker()) return;
      const response = await this.fetchImpl(`${this.origin}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { Accept: "application/json" },
        credentials: "include",
      });
      if (!response.ok) {
        if (REJECTED_REFRESH_STATUSES.has(response.status)) clearSessionMarker();
        return;
      }
      const body = (await response.json()) as {
        accessToken?: string;
        refreshToken?: string;
        accessTokenExpiresAt?: string;
      };
      const record = sessionFromTokens(body);
      if (record) this.setSession(record);
    } catch {
      // Offline or unreachable provider: stay anonymous and let the user sign in.
    } finally {
      this.restoreInFlight = null;
      this.markRestored();
    }
  }

  private settleRestore(): boolean {
    if (this.restored) return false;
    this.restored = true;
    return true;
  }

  private async refreshOnce(): Promise<SessionTokens> {
    const refreshToken = this.session?.refreshToken;
    const canUseCookie = hasSessionMarker();
    if (!refreshToken && !canUseCookie) {
      this.signOut();
      throw new Error("No refresh token");
    }
    const headers = new Headers({ Accept: "application/json" });
    const init: RequestInit = {
      method: "POST",
      headers,
      credentials: "include",
    };
    // Prefer the in-memory token when present; otherwise the httpOnly cookie alone is
    // enough for InventoryX's empty-body refresh.
    if (refreshToken) {
      headers.set("Content-Type", "application/json");
      init.body = JSON.stringify({ refreshToken });
    }
    const response = await this.fetchImpl(`${this.origin}/api/v1/auth/refresh`, init);
    if (!response.ok) {
      // Only the provider disowning the refresh token ends the session. A 500, 429, or
      // network failure is the refresh endpoint being unavailable, and signing out there
      // would evict a user whose tokens are still valid.
      if (!REJECTED_REFRESH_STATUSES.has(response.status)) {
        throw new Error(`Refresh unavailable (${String(response.status)})`);
      }
      this.signOut();
      throw new Error("Refresh failed");
    }
    const body = (await response.json()) as {
      accessToken: string;
      refreshToken?: string;
      accessTokenExpiresAt?: string;
    };
    const tokens: SessionTokens = {
      accessToken: body.accessToken,
      refreshToken: body.refreshToken ?? refreshToken ?? "",
    };
    if (body.accessTokenExpiresAt) {
      tokens.accessTokenExpiresAt = body.accessTokenExpiresAt;
    }
    if (this.session) {
      this.session = {
        ...this.session,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: body.accessTokenExpiresAt ?? this.session.expiresAt,
      };
      this.syncSnapshot();
    }
    this.emit({ type: "refresh", clearCache: false, lockRegister: false });
    return tokens;
  }

  private syncSnapshot(): void {
    if (!this.session) {
      this.snapshotCache = null;
      return;
    }
    const {
      accessToken: _accessToken,
      refreshToken: _refreshToken,
      ...snapshot
    } = this.session;
    this.snapshotCache = snapshot;
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

export const sessionManager = new SessionManager({
  origin: inventoryxOrigin,
});
