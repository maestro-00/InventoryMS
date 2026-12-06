import { useQuery } from "@tanstack/react-query";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { fetchZReport, zReportQueryKey } from "./shifts-api";

export function ZReport({ shiftId }: { shiftId: string }) {
  const report = useQuery({
    queryKey: zReportQueryKey(shiftId),
    queryFn: () => fetchZReport(shiftId),
  });

  if (report.isLoading) return <p>Loading Z report…</p>;
  if (report.isError) return <p role="alert">Z report unavailable.</p>;
  if (!report.data) return <p>Z report unavailable.</p>;

  return (
    <article aria-label="Z report" className="space-y-3">
      <h2>Z report</h2>
      <p>
        InventoryX calculates the final expected cash and variance. A variance at or
        above the business threshold is flagged for manager review.
      </p>
      <table className="w-full border-collapse text-sm">
        <caption>Shift totals</caption>
        <tbody>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Sales
            </th>
            <td className="py-1 text-right tabular-nums">
              {formatGhanaMoney(report.data.sales)}
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Cash tendered
            </th>
            <td className="py-1 text-right tabular-nums">
              {formatGhanaMoney(report.data.cashTendered)}
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Refunds
            </th>
            <td className="py-1 text-right tabular-nums">
              {formatGhanaMoney(report.data.refunds)}
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Discounts
            </th>
            <td className="py-1 text-right tabular-nums">
              {formatGhanaMoney(report.data.discounts)}
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Voids
            </th>
            <td className="py-1 text-right tabular-nums">{report.data.voids}</td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Expected cash
            </th>
            <td className="py-1 text-right tabular-nums">
              {formatGhanaMoney(report.data.expectedCash)}
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Counted cash
            </th>
            <td className="py-1 text-right tabular-nums">
              {report.data.countedCash === null
                ? "Pending count"
                : formatGhanaMoney(report.data.countedCash)}
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1 pr-6 text-left font-medium">
              Variance
            </th>
            <td className="py-1 text-right tabular-nums">
              {report.data.variance === null
                ? "Pending count"
                : formatGhanaMoney(report.data.variance)}
            </td>
          </tr>
        </tbody>
      </table>
      <button
        type="button"
        onClick={() => {
          window.print();
        }}
      >
        Print Z report
      </button>
    </article>
  );
}
