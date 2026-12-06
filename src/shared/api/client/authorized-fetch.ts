import { sessionManager } from "../../auth/session-manager";
import { inventoryxUrl } from "./inventoryx-origin";

export class UncertainOutcomeError extends Error {
  readonly kind = "uncertain" as const;

  constructor(cause: unknown) {
    super(
      "The request may have reached the server; check its existing operation before retrying.",
      { cause },
    );
    this.name = "UncertainOutcomeError";
  }
}

/** Marks the single retry a request is allowed after a refresh, so a 401 cannot loop. */
export const RETRY_AFTER_REFRESH_HEADER = "X-Retry-After-Refresh";

/** Adds the bearer token and the JSON defaults every InventoryX endpoint expects. */
export function withAuthHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  const token = sessionManager.getAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", headers.get("Accept") || "application/json");
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

/**
 * Retry an unauthenticated response once. An expired bearer token may also produce
 * 403 when the API accepts an Identity cookie without the bearer token's app role.
 * Only refresh that 403 when the access token has actually expired, so a real role
 * denial remains visible.
 */
export function shouldRefreshAndRetry(status: number, headers: Headers): boolean {
  if (headers.get(RETRY_AFTER_REFRESH_HEADER) === "1") return false;
  if (!sessionManager.getAccessToken()) return false;
  if (status === 401) return true;
  if (status !== 403) return false;
  const expiresAt = sessionManager.getSnapshot()?.expiresAt;
  if (!expiresAt) return false;
  const expiry = Date.parse(expiresAt);
  return Number.isFinite(expiry) && Date.now() >= expiry;
}

/**
 * `fetch` for endpoints the typed client does not cover. Shares the bearer and
 * refresh-then-retry behaviour of `inventoryxClient` so an expired access token is
 * renewed here too instead of surfacing as a bare failure.
 */
export async function authorizedFetch(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const requestUrl = inventoryxUrl(url);
  const headers = withAuthHeaders(init);
  const method = (init?.method ?? "GET").toUpperCase();
  let response: Response;
  try {
    response = await fetch(requestUrl, { ...init, headers, credentials: "include" });
  } catch (error) {
    if (
      init?.signal?.aborted ||
      (error instanceof DOMException && error.name === "AbortError")
    )
      throw error;
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      throw new UncertainOutcomeError(error);
    }
    throw error;
  }
  if (!shouldRefreshAndRetry(response.status, headers)) return response;

  try {
    await sessionManager.refresh();
  } catch {
    return response;
  }

  const retryHeaders = withAuthHeaders(init);
  retryHeaders.set(RETRY_AFTER_REFRESH_HEADER, "1");
  return fetch(requestUrl, { ...init, headers: retryHeaders, credentials: "include" });
}
