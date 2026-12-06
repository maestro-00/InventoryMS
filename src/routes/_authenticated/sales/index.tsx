import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { SaleHistory } from "../../../features/pos/sales/sale-history";

const STATUSES = ["Completed", "PartiallyReturned", "Returned", "Voided"] as const;
type SalesSearch = { from?: string; to?: string; locationId?: string; status?: string };

export const Route = createFileRoute("/_authenticated/sales/")({
  validateSearch: (search: Record<string, unknown>): SalesSearch => {
    const next: SalesSearch = {};
    if (typeof search.from === "string") next.from = search.from;
    if (typeof search.to === "string") next.to = search.to;
    if (typeof search.locationId === "string") next.locationId = search.locationId;
    if (
      typeof search.status === "string" &&
      STATUSES.includes(search.status as (typeof STATUSES)[number])
    )
      next.status = search.status;
    return next;
  },
  component: SalesIndexPage,
});

function SalesIndexPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const activeLocationId = useActiveLocationId();
  const locationId = search.locationId ?? activeLocationId;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Sales history</h1>
      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Sale history filters"
      >
        <label className="flex flex-col gap-1 text-sm">
          From
          <input
            type="date"
            value={search.from ?? ""}
            onChange={(event) =>
              void navigate({
                search: (current) => {
                  const { from: _from, ...rest } = current;
                  return event.target.value
                    ? { ...rest, from: event.target.value }
                    : rest;
                },
              })
            }
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          To
          <input
            type="date"
            value={search.to ?? ""}
            onChange={(event) =>
              void navigate({
                search: (current) => {
                  const { to: _to, ...rest } = current;
                  return event.target.value
                    ? { ...rest, to: event.target.value }
                    : rest;
                },
              })
            }
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Location
          <input value={locationId} readOnly aria-label="Current location filter" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Status
          <select
            value={search.status ?? ""}
            onChange={(event) =>
              void navigate({
                search: (current) => {
                  const { status: _status, ...rest } = current;
                  return event.target.value
                    ? { ...rest, status: event.target.value }
                    : rest;
                },
              })
            }
          >
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace(/([a-z])([A-Z])/g, "$1 $2")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SaleHistory
        filters={{
          ...(locationId ? { locationId } : {}),
          ...(search.from
            ? { from: new Date(`${search.from}T00:00:00.000Z`).toISOString() }
            : {}),
          ...(search.to
            ? { to: new Date(`${search.to}T23:59:59.999Z`).toISOString() }
            : {}),
          ...(search.status ? { status: search.status } : {}),
        }}
      />
    </main>
  );
}
