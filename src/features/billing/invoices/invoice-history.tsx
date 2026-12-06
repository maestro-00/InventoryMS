import { useMutation, useQuery } from "@tanstack/react-query";
import {
  downloadDataExport,
  downloadInvoicePdf,
  fetchInvoicePage,
  startDataExport,
} from "../api/billing-queries";
import { Button } from "../../../shared/ui/button";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useState } from "react";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { useSession } from "../../../shared/auth/session-context";
import {
  permissionRevisionFor,
  scopedQueryKey,
} from "../../../shared/api/client/query-scope";

export function InvoiceHistory() {
  const { session } = useSession();
  const [page, setPage] = useState(1);
  const invoices = useQuery({
    queryKey: [
      ...scopedQueryKey({
        tenantId: session?.tenantId ?? "anonymous",
        permissionRevision: permissionRevisionFor(session),
        resource: "billing-invoices",
      }),
      page,
    ],
    queryFn: () => fetchInvoicePage(page),
    enabled: Boolean(session?.tenantId),
  });
  const download = useMutation({ mutationFn: downloadInvoicePdf });
  const problem = toProblem(invoices.error ?? download.error);
  async function saveInvoice(id: string, number: string) {
    try {
      const pdf = await download.mutateAsync(id);
      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${number}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 0);
    } catch {
      // The mutation exposes the download problem above.
    }
  }
  return (
    <section aria-label="Invoices" className="flex flex-col gap-3">
      <h2>Invoices</h2>
      {problem ? <ProblemSummary problem={problem} /> : null}
      <ul>
        {(invoices.data?.items ?? []).map((invoice) => (
          <li key={invoice.id}>
            {invoice.number} · {invoice.status} ·{" "}
            {formatGhanaMoney(invoice.amount, invoice.currency)}
            <Button
              type="button"
              disabled={download.isPending}
              onClick={() => {
                void saveInvoice(invoice.id, invoice.number);
              }}
            >
              Download PDF
            </Button>
          </li>
        ))}
      </ul>
      {invoices.data && invoices.data.totalCount > invoices.data.pageSize ? (
        <div className="flex items-center gap-3">
          <Button
            type="button"
            disabled={page <= 1}
            onClick={() => {
              setPage(page - 1);
            }}
          >
            Previous
          </Button>
          <span>
            Page {page} of{" "}
            {Math.ceil(invoices.data.totalCount / invoices.data.pageSize)}
          </span>
          <Button
            type="button"
            disabled={page * invoices.data.pageSize >= invoices.data.totalCount}
            onClick={() => {
              setPage(page + 1);
            }}
          >
            Next
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export function DataExportPanel() {
  const [jobId, setJobId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: startDataExport,
    onSuccess: (result) => {
      setJobId(result.jobId);
    },
  });
  const download = useMutation({ mutationFn: downloadDataExport });
  const problem = toProblem(start.error ?? download.error);

  return (
    <section aria-label="Data export" className="flex flex-col gap-3">
      <h2>Full data export</h2>
      <p className="text-sm text-muted-foreground">
        Export your business records before a planned cancellation or retention purge.
        Only records permitted for your owner account are included; the server reports
        when the archive is ready to download.
      </p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          onClick={() => {
            start.mutate();
          }}
          disabled={start.isPending}
        >
          Start export
        </Button>
        {jobId ? (
          <Button
            type="button"
            disabled={download.isPending}
            onClick={() => {
              download.mutate(jobId);
            }}
          >
            {download.isPending ? "Downloading…" : "Download export"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export { RecoveryPanel } from "../subscription/recovery-panel";
