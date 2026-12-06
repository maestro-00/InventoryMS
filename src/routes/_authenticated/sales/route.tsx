import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/sales")({
  beforeLoad: ({ context }) => {
    const permissions = context.session?.permissions ?? [];
    if (
      !permissions.includes("Sell") &&
      !permissions.includes("ViewReports") &&
      context.session?.role !== "Owner" &&
      context.session?.role !== "Administrator" &&
      context.session?.role !== "Manager"
    ) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- router redirect
      throw redirect({ to: "/dashboard" });
    }
  },
  component: () => <Outlet />,
});
