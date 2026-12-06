import { useQuery } from "@tanstack/react-query";
import { fetchAuditLog } from "../api/staff-api";

export function AuditLogPanel() {
  const query = useQuery({
    queryKey: ["staff", "audit"],
    queryFn: () => fetchAuditLog(),
  });

  return (
    <section aria-label="Audit log" className="space-y-3">
      <h2>Sensitive audit history</h2>
      {query.isPending ? <p role="status">Loading audit history…</p> : null}
      {query.isError ? <p role="alert">Failed to load audit log.</p> : null}
      <div className="overflow-x-auto rounded-md border">
        <table className="min-w-full border-collapse text-sm">
          <caption className="p-3 text-left font-medium">Paged audit entries</caption>
          <thead>
            <tr className="border-y bg-muted/40">
              <th className="whitespace-nowrap p-3 text-left" scope="col">
                When
              </th>
              <th className="p-3 text-left" scope="col">
                Actor
              </th>
              <th className="p-3 text-left" scope="col">
                Action
              </th>
              <th className="p-3 text-left" scope="col">
                Target
              </th>
              <th className="p-3 text-left" scope="col">
                Available changes
              </th>
            </tr>
          </thead>
          <tbody>
            {(query.data?.items ?? []).map((entry, index) => (
              <tr className="border-b last:border-0" key={entry.id ?? index}>
                <td className="whitespace-nowrap p-3">
                  <time dateTime={entry.occurredAt}>
                    {formatAuditTime(entry.occurredAt)}
                  </time>
                </td>
                <td className="p-3">{entry.actor ?? "—"}</td>
                <td className="p-3">{formatAuditAction(entry.action)}</td>
                <td className="p-3">
                  {entry.targetPath === "/staff" && entry.target ? (
                    <a href="/staff">{entry.target}</a>
                  ) : (
                    (entry.target ?? "—")
                  )}
                </td>
                <td className="p-3">
                  {entry.changes?.length
                    ? entry.changes.join(", ")
                    : "Change details unavailable"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function formatAuditTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function formatAuditAction(value: string): string {
  const words = value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ")
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}
