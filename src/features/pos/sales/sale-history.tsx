import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { formatOccurredAt } from "../../../shared/utils/date-time";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../shared/ui/table";
import { fetchSales } from "./api/sales-api";

export function SaleHistory({
  filters = {},
}: {
  filters?: import("./api/sales-api").SalesQuery;
}) {
  const sales = useQuery({
    queryKey: ["sales", filters],
    queryFn: () => fetchSales(filters),
  });

  if (sales.isPending) return <LoadingState label="Loading sale history" />;
  if (sales.isError) return <ProblemSummary problem={toProblem(sales.error)} />;

  if (sales.data.items.length === 0) {
    return <p>No sales yet. Completed sales appear here with their totals.</p>;
  }

  return (
    <Table aria-label="Sale history">
      <TableHeader>
        <TableRow>
          <TableHead>Completed</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Total</TableHead>
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sales.data.items.map((sale) => (
          <TableRow key={sale.id}>
            <TableCell>{formatOccurredAt(sale.occurredAt)}</TableCell>
            <TableCell>{sale.status}</TableCell>
            <TableCell>{formatGhanaMoney(sale.grandTotal)}</TableCell>
            <TableCell>
              <Link
                className="min-h-11 underline"
                to="/sales/$saleId"
                params={{ saleId: sale.id }}
                search={(previous) => previous}
              >
                View receipt and actions
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
