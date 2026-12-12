import type { APIRequestContext } from "@playwright/test";

export interface UxProviderCredentials {
  origin: string;
  email: string;
  password: string;
}

export interface UxProviderSession {
  accessToken: string;
}

/** Authenticates against the configured provider without saving credentials or tokens. */
export async function createUxProviderSession(
  request: APIRequestContext,
  credentials: UxProviderCredentials,
): Promise<UxProviderSession> {
  const response = await request.fetch(`${credentials.origin}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    data: { email: credentials.email, password: credentials.password },
    ignoreHTTPSErrors: true,
  });
  const body: unknown = await response.json().catch(() => null);
  if (
    !response.ok() ||
    typeof body !== "object" ||
    body === null ||
    !("accessToken" in body) ||
    typeof body.accessToken !== "string" ||
    body.accessToken.length === 0
  ) {
    throw new Error(
      `The configured provider session could not be created (HTTP ${String(response.status())}).`,
    );
  }
  return { accessToken: body.accessToken };
}

export function uxProviderHeaders(session: UxProviderSession): Record<string, string> {
  return {
    Authorization: `Bearer ${session.accessToken}`,
    "Content-Type": "application/json",
  };
}
