import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CountWorkflow } from "../../../../features/inventory/counts/count-workflow";
import { fetchStockCount } from "../../../../features/inventory/counts/api/counts-api";
import { ProblemSummary, toProblem } from "../../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../../shared/ui/states/ui-state";

export const Route = createFileRoute("/_authenticated/inventory/counts/$countId")({
  component: CountDetailPage,
});

function CountDetailPage() {
  const { countId } = Route.useParams();
  const count = useQuery({
    queryKey: ["stock-count", countId],
    queryFn: () => fetchStockCount(countId),
  });
  const problem = toProblem(count.error);

  if (count.isPending) return <LoadingState label="Loading saved count" />;
  if (problem) return <ProblemSummary problem={problem} />;
  if (!count.data) return <p>Saved count unavailable.</p>;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Stock count</h1>
      <CountWorkflow
        initialCount={count.data.count}
        {...(count.data.etag ? { initialEtag: count.data.etag } : {})}
      />
    </div>
  );
}
