import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { RegistrationForm } from "../features/auth/registration-form";
import {
  PublicAuthLayout,
  RegisterLeftPanel,
} from "../features/marketing/layout/public-auth-layout";
import { useSession } from "../shared/auth/session-context";
import {
  parseAccountEntryIntent,
  parseInternalRedirect,
  planIntentReturnTarget,
} from "../shared/auth/redirect-target";

export const Route = createFileRoute("/register")({
  validateSearch: (search: Record<string, unknown>) => parseAccountEntryIntent(search),
  beforeLoad: async ({ context, search }) => {
    await context.sessionManager.whenRestored();
    if (!context.sessionManager.getSnapshot()) return;
    const intent = parseAccountEntryIntent(search);
    const destination = parseInternalRedirect(
      intent.redirect ?? planIntentReturnTarget(intent) ?? undefined,
    );
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- router redirect
    throw redirect(
      destination
        ? { to: destination.to, search: destination.search }
        : { to: "/dashboard" },
    );
  },
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const { manager } = useSession();
  const intent = Route.useSearch();

  return (
    <PublicAuthLayout
      backgroundImage="/images/marketing/registration.webp"
      imagePosition="center 42%"
      leftContent={<RegisterLeftPanel />}
      rightContent={
        <>
          <h1 className="mb-1 text-2xl font-bold text-foreground">
            Create your business
          </h1>
          <p className="mb-6 text-sm text-muted-foreground">
            Start your 14-day Professional trial — no credit card needed.
          </p>
          <RegistrationForm
            hasPlanIntent={Boolean(intent.plan && intent.cycle)}
            onRegistered={(result) => {
              manager.setSession({
                userId: result.tenantId,
                tenantId: result.tenantId,
                role: "Owner",
                permissions: [
                  "Sell",
                  "Refund",
                  "Discount",
                  "VoidSale",
                  "ViewProfit",
                  "ManageStock",
                  "ManagePurchasing",
                  "ManagePricing",
                  "ManageUsers",
                  "ViewReports",
                  "ApproveAdjustments",
                ],
                locationScope: [],
                expiresAt: result.accessTokenExpiresAt,
                accessToken: result.accessToken,
                refreshToken: result.refreshToken,
              });
              void navigate({
                to: "/onboarding",
                search: {
                  ...(intent.plan ? { plan: intent.plan } : {}),
                  ...(intent.cycle ? { cycle: intent.cycle } : {}),
                  ...(intent.redirect ? { redirect: intent.redirect } : {}),
                },
              });
            }}
          />
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link
              to="/login"
              search={{
                ...(intent.plan ? { plan: intent.plan } : {}),
                ...(intent.cycle ? { cycle: intent.cycle } : {}),
                ...(intent.redirect ? { redirect: intent.redirect } : {}),
              }}
              className="font-medium text-primary hover:underline"
            >
              Sign in
            </Link>
          </p>
        </>
      }
    />
  );
}
