import { formatGhanaMoney } from "../../../shared/money/decimal";
import type { ReportKind } from "../api/reports-api";

function asRowArray(value: unknown): Array<Record<string, string | number>> {
  return Array.isArray(value) ? (value as Array<Record<string, string | number>>) : [];
}

function moneyField(value: unknown, fallback = "0"): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return fallback;
}

export function StandardReportTable({
  kind,
  data,
  canViewProfit,
}: {
  kind: ReportKind;
  data: Record<string, unknown>;
  canViewProfit: boolean;
}) {
  if (kind === "sales") {
    const rows = asRowArray(data.rows);
    if (!rows.length)
      return (
        <p role="status">
          No sales match these filters. Change the date or location scope to see other
          results.
        </p>
      );
    return (
      <table>
        <caption>Sales report</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Location</th>
            <th scope="col">Staff</th>
            <th scope="col">Total</th>
            <th scope="col">Status</th>
            <th scope="col">Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row.saleId)}>
              <td>
                <time dateTime={String(row.occurredAt)}>
                  {formatReportDate(String(row.occurredAt))}
                </time>
              </td>
              <td>{String(row.locationName ?? "Location unavailable")}</td>
              <td>{String(row.staffName ?? "Staff member unavailable")}</td>
              <td>{formatGhanaMoney(String(row.total))}</td>
              <td>{String(row.status)}</td>
              <td>
                <a href={`/sales/${encodeURIComponent(String(row.saleId))}`}>
                  View sale
                </a>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4}>Total sales</td>
            <td colSpan={2}>{formatGhanaMoney(moneyField(data.totalSales))}</td>
          </tr>
        </tfoot>
      </table>
    );
  }

  if (kind === "profit") {
    if (!canViewProfit) {
      return <p role="status">Profit columns require ViewProfit.</p>;
    }
    const rows = asRowArray(data.rows) as Array<Record<string, string>>;
    if (!rows.length)
      return <p role="status">No profit results match these filters.</p>;
    return (
      <table>
        <caption>Profit report</caption>
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Revenue</th>
            <th scope="col">Cost</th>
            <th scope="col">Gross profit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.productId}>
              <td>{row.productName}</td>
              <td>{formatGhanaMoney(row.revenue ?? "0")}</td>
              <td>{formatGhanaMoney(row.cost ?? "0")}</td>
              <td>{formatGhanaMoney(row.grossProfit ?? "0")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (kind === "tax") {
    const components = asRowArray(data.components) as Array<Record<string, string>>;
    if (!components.length)
      return <p role="status">No tax components were recorded for this period.</p>;
    return (
      <table>
        <caption>Ghana tax report</caption>
        <thead>
          <tr>
            <th scope="col">Code</th>
            <th scope="col">Name</th>
            <th scope="col">Rate</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {components.map((row) => (
            <tr key={row.code}>
              <td>{row.code}</td>
              <td>{row.name}</td>
              <td>{row.rate}</td>
              <td>{formatGhanaMoney(row.amount ?? "0")}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Total tax</td>
            <td>{formatGhanaMoney(moneyField(data.totalTax))}</td>
          </tr>
        </tfoot>
      </table>
    );
  }

  const rows = asRowArray(data.rows);
  if (!rows.length)
    return (
      <p role="status">
        No {reportKindName(kind).toLowerCase()} records match these filters.
      </p>
    );
  return (
    <table>
      <caption>{reportKindName(kind)} report</caption>
      <thead>
        <tr>
          <th scope="col">Row</th>
          <th scope="col">Detail</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            <td>
              {String(
                row.productName ??
                  row.supplierName ??
                  row.staffName ??
                  (row.staffId ? "Staff member unavailable" : index),
              )}
            </td>
            <td>
              {String(
                row.value ??
                  row.orderedValue ??
                  row.sales ??
                  row.onHand ??
                  row.status ??
                  "",
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function formatReportDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

export function reportKindName(kind: ReportKind): string {
  return (
    {
      sales: "Sales",
      profit: "Profit",
      stock: "Stock",
      purchasing: "Purchasing",
      staff: "Staff",
      tax: "Tax",
    } as const
  )[kind];
}
