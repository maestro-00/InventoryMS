import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { AppShell } from "../app/providers/app-shell";
import { SubscriptionBanner } from "../app/providers/subscription-gate";
import {
  buildNavigationGroups,
  resolvePrimaryShellCta,
} from "../app/navigation/nav-config";
import { ShiftStatusChip } from "../app/navigation/shift-status-chip";
import { evaluateAccess } from "../shared/auth/access-policy";
import { internalRedirectFromLocation } from "../shared/auth/redirect-target";
import { useSession } from "../shared/auth/session-context";
import { useOnlineStatus } from "../shared/hooks/use-online-status";
import {
  getPendingSaleCount,
  subscribePendingSaleCount,
} from "../features/offline-sync/pending-sale-count-store";
import { SignOutButton } from "../features/auth/sign-out";
import { LocationSwitcher } from "../shared/location/use-active-location";
import { useTenant } from "../features/tenant/api/tenant-queries";
import { cn } from "../shared/utils/cn";
import type { NavItem } from "../app/navigation/nav-config";
import { UnsavedNavigationBlocker } from "../shared/forms/use-unsaved-work-guard";
import { useAccessContext } from "../shared/auth/access-context";
import {
  DESTINATIONS,
  evaluateDestinationAccess,
} from "../app/navigation/destination-registry";

function oauthTokenSearch(
  search: Record<string, unknown>,
): Record<string, string> | null {
  const accessToken = search.accessToken;
  const refreshToken = search.refreshToken;
  if (typeof accessToken !== "string" || typeof refreshToken !== "string") return null;
  const params: Record<string, string> = { accessToken, refreshToken };
  const expiresAt = search.accessTokenExpiresAt;
  if (typeof expiresAt === "string") params.accessTokenExpiresAt = expiresAt;
  return params;
}

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ context, location }) => {
    await context.sessionManager.whenRestored();
    const session = context.sessionManager.getSnapshot();

    const access = evaluateAccess({
      session,
      isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
    });
    if (!access.allowed) {
      const returnTarget = internalRedirectFromLocation(
        location.pathname,
        location.searchStr,
      );
      const tokenParams = oauthTokenSearch(location.search);
      if (tokenParams && location.pathname !== "/auth/google-callback") {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- router redirect
        throw redirect({
          to: "/auth/google-callback",
          search: {
            ...tokenParams,
            redirect: returnTarget,
          },
        });
      }
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- router redirect
      throw redirect({
        to: "/login",
        search: { redirect: returnTarget },
      });
    }
    return { session };
  },
  component: AuthenticatedLayout,
});

function routeLabel(pathname: string): string {
  const segment = pathname.split("/").filter(Boolean).pop() ?? "dashboard";
  return segment
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function AuthenticatedLayout() {
  const { session } = useSession();
  const navigate = useNavigate();
  const tenant = useTenant();
  const accessQuery = useAccessContext();
  const isOnline = useOnlineStatus();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const pendingSaleCount = useSyncExternalStore(
    subscribePendingSaleCount,
    getPendingSaleCount,
    getPendingSaleCount,
  );

  const navigationGroups = session
    ? buildNavigationGroups(
        session,
        tenant.data?.tenant.onboardingChecklist,
        accessQuery.data ?? null,
      )
    : [];

  const tenantLabel = tenant.data?.tenant.name;
  const roleLabel = session?.role;
  const primaryCta = session ? resolvePrimaryShellCta(session) : undefined;
  const currentDestination = DESTINATIONS.filter(
    (destination) =>
      pathname === destination.route || pathname.startsWith(`${destination.route}/`),
  ).sort((a, b) => b.route.length - a.route.length)[0];
  const currentAccess =
    currentDestination && session && accessQuery.data
      ? evaluateDestinationAccess(currentDestination, {
          session,
          accessContext: accessQuery.data,
        })
      : null;
  const currentPage = currentDestination?.title ?? routeLabel(pathname);

  const renderNavLink = (item: NavItem, className: string, onNavigate?: () => void) => (
    <Link
      to={item.to}
      className={className}
      activeProps={{
        className: cn(className, "app-sidebar-active text-navy-foreground"),
        "aria-current": "page",
      }}
      inactiveProps={{ className }}
      onClick={() => {
        onNavigate?.();
      }}
    >
      {item.icon ? (
        <item.icon className="size-4 shrink-0 opacity-90" aria-hidden />
      ) : null}
      {item.label}
      {item.accessState === "planLocked" ? (
        <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
          {item.requiredPlanLabel ?? "Plan"}
        </span>
      ) : null}
      {item.accessState === "readOnly" ? (
        <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
          Read only
        </span>
      ) : null}
    </Link>
  );

  return (
    <AppShell
      isOnline={isOnline}
      pendingSaleCount={pendingSaleCount}
      navigationGroups={navigationGroups}
      locationControl={<LocationSwitcher />}
      shiftControl={<ShiftStatusChip />}
      {...(tenantLabel ? { tenantLabel } : {})}
      {...(roleLabel ? { roleLabel } : {})}
      {...(primaryCta ? { primaryCta } : {})}
      renderFooterControl={() => (
        <SignOutButton
          variant="ghost"
          size="sm"
          showIcon
          className="min-h-touch w-full justify-start gap-2 px-3 text-sm font-normal text-navy-foreground/70 hover:bg-navy-light/60 hover:text-navy-foreground"
          onSignedOut={() => {
            void navigate({ to: "/login" });
          }}
        />
      )}
      breadcrumb={
        <p className="truncate text-sm text-navy-foreground/70">
          {tenantLabel ? (
            <>
              <span className="text-navy-foreground/90">{tenantLabel}</span>
              <span className="mx-1.5 text-navy-foreground/40">/</span>
            </>
          ) : null}
          <span className="text-navy-foreground">{currentPage}</span>
        </p>
      }
      renderLink={renderNavLink}
    >
      <UnsavedNavigationBlocker />
      <SubscriptionBanner />
      {accessQuery.isPending ? (
        <div role="status" className="rounded-lg border bg-card p-5">
          Checking your access…
        </div>
      ) : null}
      {accessQuery.isError ||
      !accessQuery.data ||
      accessQuery.data.accessMode === "unavailable" ? (
        <div
          role="alert"
          className="rounded-lg border border-amber-700 bg-amber-50 p-5"
        >
          <h1 className="font-semibold">Access details are unavailable</h1>
          <p className="mt-1 text-sm">
            Protected business information is paused until access can be confirmed.
          </p>
          <button
            type="button"
            className="mt-3 underline"
            onClick={() => void accessQuery.refetch()}
          >
            Try again
          </button>
        </div>
      ) : null}
      {accessQuery.data && currentAccess?.state === "planLocked" ? (
        <div
          role="status"
          className="rounded-lg border border-amber-700 bg-amber-50 p-5"
        >
          <h1 className="font-semibold">
            {currentDestination?.title} is not included in your plan
          </h1>
          <p className="mt-1 text-sm">
            {currentAccess.requiredPlanLabel
              ? `Available with ${currentAccess.requiredPlanLabel}. `
              : ""}
            {currentAccess.nextAction === "contactOwner"
              ? "Contact your business owner to review this feature."
              : "Review plan options to enable this feature."}
          </p>
        </div>
      ) : null}
      {accessQuery.data && currentAccess?.state === "forbidden" ? (
        <div role="status" className="rounded-lg border bg-card p-5">
          <h1 className="font-semibold">This task is not available to your role</h1>
          <p className="mt-1 text-sm">
            Contact your business owner if you need access.
          </p>
        </div>
      ) : null}
      {accessQuery.data &&
      (!currentDestination ||
        currentAccess?.state === "allowed" ||
        currentAccess?.state === "readOnly") ? (
        <Outlet />
      ) : null}
    </AppShell>
  );
}
