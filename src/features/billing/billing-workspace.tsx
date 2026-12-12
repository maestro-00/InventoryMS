import { Link, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../shared/ui/patterns/page-header";

const sections = [
  { to: "/settings/billing", label: "Overview" },
  { to: "/settings/billing/plans", label: "Plans" },
  { to: "/settings/billing/methods", label: "Payment methods" },
  { to: "/settings/billing/invoices", label: "Invoices" },
  { to: "/settings/billing/details", label: "Business data and cancellation" },
] as const;

export function BillingWorkspace() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader
        title="Billing and data control"
        description="Review your current subscription, payment settings and business records."
      />
      <nav
        aria-label="Billing sections"
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
      >
        {sections.map((section) => (
          <Link
            key={section.to}
            to={section.to}
            activeOptions={{ exact: true }}
            activeProps={{ className: "border-primary bg-primary/10 text-foreground" }}
            className="min-h-touch shrink-0 rounded-md border px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
          >
            {section.label}
          </Link>
        ))}
      </nav>
      <Outlet />
    </main>
  );
}
