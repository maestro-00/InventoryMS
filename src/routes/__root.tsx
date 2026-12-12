import type { QueryClient } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import type { SessionSnapshot } from "../shared/auth/access-policy";
import type { SessionManager } from "../shared/auth/session-manager";
import { RouteErrorBoundary } from "../app/providers/error-boundary";

export interface RouterContext {
  /** Last rendered snapshot. Guards read the manager instead; see `_authenticated`. */
  session: SessionSnapshot | null;
  /**
   * Guards resolve the session through the manager so `beforeLoad` sees the session that
   * exists now, not the one React has finished rendering.
   */
  sessionManager: SessionManager;
  /** Shared with route loaders so prefetch and `useQuery` hit the same cache. */
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFound,
});

function RootLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    if (pathname !== "/") document.getElementById("boot-brand")?.remove();
  }, [pathname]);

  return (
    <RouteErrorBoundary>
      <Outlet />
    </RouteErrorBoundary>
  );
}

function NotFound() {
  return (
    <main id="main-content" className="p-6">
      <h1>Page not found</h1>
    </main>
  );
}
