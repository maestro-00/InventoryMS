import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useMemo } from "react";
import { ReportFilters } from "../../../features/reports/filters/report-filters";
import { StandardReportTable } from "../../../features/reports/standard-reports/report-table";
import { ReportExportPanel } from "../../../features/reports/exports/export-panel";
import { ReportSchedulesPanel } from "../../../features/reports/schedules/schedules-panel";
import {
  fetchReport,
  ReportRequestError,
  type ReportFilter,
  type ReportKind,
} from "../../../features/reports/api/reports-api";
import { reportKindName } from "../../../features/reports/standard-reports/report-table";
import { fetchLocations } from "../../../features/inventory/locations/api/locations-api";

const KINDS: ReportKind[] = ["sales", "profit", "stock", "purchasing", "staff", "tax"];

const ReportChart = lazy(async () => {
  const { ReportChart: Chart } =
    await import("../../../features/reports/charts/report-chart");
  return { default: Chart };
});

type ReportsSearch = {
  kind?: ReportKind;
  from?: string;
  to?: string;
  locationId?: string;
};

export const Route = createFileRoute("/_authenticated/reports/")({
  validateSearch: (search: Record<string, unknown>): ReportsSearch => {
    const kind =
      typeof search.kind === "string" && KINDS.includes(search.kind as ReportKind)
        ? (search.kind as ReportKind)
        : "sales";
    const next: ReportsSearch = { kind };
    if (typeof search.from === "string") next.from = search.from;
    if (typeof search.to === "string") next.to = search.to;
    if (typeof search.locationId === "string") next.locationId = search.locationId;
    return next;
  },
  beforeLoad: ({ context }) => {
    const permissions = context.session?.permissions ?? [];
    if (!permissions.includes("ViewReports") && context.session?.role === "Cashier") {
      throw new Error("Reports require ViewReports");
    }
  },
  component: ReportsPage,
});

function ReportsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const session = Route.useRouteContext().session;
  const canViewProfit =
    Boolean(session?.permissions.includes("ViewProfit")) ||
    session?.role === "Owner" ||
    session?.role === "Administrator" ||
    session?.role === "Manager";

  const defaultFrom = useMemo(() => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - 7);
    return date.toISOString();
  }, []);
  const defaultTo = useMemo(() => new Date().toISOString(), []);

  const kind = search.kind ?? "sales";
  const filter: ReportFilter = {
    from: search.from ?? defaultFrom,
    to: search.to ?? defaultTo,
    ...(search.locationId ? { locationId: search.locationId } : {}),
  };

  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: () => fetchLocations(),
  });
  const report = useQuery({
    queryKey: ["report", kind, filter],
    queryFn: () => fetchReport(kind, filter),
  });

  const chartPoints =
    kind === "sales" && report.data
      ? (
          (
            report.data as {
              rows?: Array<{ saleId: string; occurredAt: string; total: string }>;
            }
          ).rows ?? []
        ).map((row) => ({
          id: row.saleId,
          label: new Intl.DateTimeFormat(undefined, {
            month: "short",
            day: "numeric",
          }).format(new Date(row.occurredAt)),
          value: Number(row.total),
        }))
      : [];

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-4">
      <h1>Reports</h1>
      <p>
        Review {reportKindName(kind).toLowerCase()} results for{" "}
        {filter.from.slice(0, 10)} through {filter.to.slice(0, 10)} at{" "}
        {locations.data?.find((location) => location.id === filter.locationId)?.name ??
          (filter.locationId ? "the selected location" : "all permitted locations")}
        .
      </p>
      {locations.isError ? (
        <p role="alert">
          Location scope could not be loaded. Review available locations and try again.
        </p>
      ) : null}
      <ReportFilters
        kind={kind}
        filter={filter}
        locations={(locations.data ?? []).map((location) => ({
          id: location.id,
          name: location.name,
        }))}
        onKindChange={(next) =>
          void navigate({
            search: (previous) => ({ ...previous, kind: next }),
          })
        }
        onFilterChange={(next) =>
          void navigate({
            search: {
              kind,
              from: next.from,
              to: next.to,
              ...(next.locationId ? { locationId: next.locationId } : {}),
            },
          })
        }
      />
      {report.isPending ? <p role="status">Loading report…</p> : null}
      {report.isError ? (
        report.error instanceof ReportRequestError && report.error.planRestricted ? (
          <section role="status" aria-label="Plan restricted report">
            <h2>This report is not included in your current plan</h2>
            <p>Report data is unavailable until the plan includes this feature.</p>
            {session?.role === "Owner" ? (
              <a href="/settings/billing/plans">Review plans</a>
            ) : (
              <p>Contact the business owner to review plan access.</p>
            )}
          </section>
        ) : report.error instanceof ReportRequestError &&
          report.error.status === 403 ? (
          <p role="alert">
            You do not have permission to view this report. Choose another permitted
            report or ask an administrator for access.
          </p>
        ) : (
          <p role="alert">
            The report could not be loaded. Review the filters and retry.
          </p>
        )
      ) : null}
      {report.data ? (
        <>
          <StandardReportTable
            kind={kind}
            data={report.data}
            canViewProfit={canViewProfit}
          />
          {kind === "sales" ? (
            <Suspense fallback={<p role="status">Loading chart…</p>}>
              <ReportChart points={chartPoints} />
            </Suspense>
          ) : null}
          <ReportExportPanel kind={kind} filter={filter} />
        </>
      ) : null}
      <ReportSchedulesPanel />
    </main>
  );
}
