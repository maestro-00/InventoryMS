/**
 * `?redirect=` arrives from the browser and is replayed after sign-in, including into the
 * provider-hosted Google flow as `returnUrl`. Only same-document paths are honoured so a
 * crafted link cannot bounce a freshly authenticated user off-site.
 */
export function internalRedirectTarget(target: string | undefined): string | null {
  if (!target) return null;
  if (!target.startsWith("/")) return null;
  // "//host" and "/\host" are both read as protocol-relative URLs by browsers.
  if (target.startsWith("//") || target.startsWith("/\\")) return null;
  // Reject C0 controls, space, and DEL that can smuggle a second scheme or header.
  for (let i = 0; i < target.length; i += 1) {
    const code = target.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return null;
  }
  return target;
}

/** Builds a safe post-login redirect from the current router location, preserving search. */
export function internalRedirectFromLocation(
  pathname: string,
  searchStr: string,
): string {
  const query =
    searchStr.length > 0
      ? searchStr.startsWith("?")
        ? searchStr
        : `?${searchStr}`
      : "";
  const candidate = `${pathname}${query}`;
  return (
    internalRedirectTarget(candidate) ?? internalRedirectTarget(pathname) ?? pathname
  );
}

export interface RedirectTarget {
  to: string;
  search: Record<string, string>;
}

export interface AccountEntryIntent {
  plan?: string;
  cycle?: "monthly" | "annual";
  redirect?: string;
}

/** Keep only a published-plan identifier, supported cycle, and same-app destination. */
export function parseAccountEntryIntent(
  search: Record<string, unknown>,
): AccountEntryIntent {
  const planValue = search["plan"];
  const cycleValue = search["cycle"];
  const redirectValue = search["redirect"];
  const plan =
    typeof planValue === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(planValue)
      ? planValue
      : undefined;
  const cycle =
    cycleValue === "monthly" || cycleValue === "annual" ? cycleValue : undefined;
  const redirect =
    typeof redirectValue === "string"
      ? (internalRedirectTarget(redirectValue) ?? undefined)
      : undefined;
  return {
    ...(plan ? { plan } : {}),
    ...(cycle ? { cycle } : {}),
    ...(redirect ? { redirect } : {}),
  };
}

export function planIntentReturnTarget(intent: AccountEntryIntent): string | null {
  if (!intent.plan || !intent.cycle) return null;
  const query = new URLSearchParams({ plan: intent.plan, cycle: intent.cycle });
  return `/settings/billing/plans?${query.toString()}`;
}

/**
 * Splits a saved location into the parts the router navigates with. A stored target keeps
 * its query string, and the router only reads search params from a separate object.
 */
export function parseInternalRedirect(
  target: string | undefined,
): RedirectTarget | null {
  const safe = internalRedirectTarget(target);
  if (!safe) return null;
  const url = new URL(safe, "http://internal.invalid");
  return { to: url.pathname, search: Object.fromEntries(url.searchParams) };
}
