import { createFileRoute, redirect } from "@tanstack/react-router";
import { LandingPage } from "../features/marketing/landing/landing-page";

export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    // Keep the public landing page available while the refresh-cookie request is
    // in flight. SessionProvider starts restoration on mount; when a session is
    // restored RoutedApp invalidates the router and this guard redirects then.
    if (context.sessionManager.getSnapshot()) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- router redirect
      throw redirect({ to: "/dashboard" });
    }
  },
  component: LandingPage,
});
