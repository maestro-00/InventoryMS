export function BatchList({
  batches,
  onTrace,
}: {
  batches: Array<{
    id: string;
    batchNumber: string;
    qty: string;
    expiresAt?: string | null;
  }>;
  onTrace?: (batchId: string) => void;
}) {
  const ordered = [...batches].sort((a, b) =>
    (a.expiresAt ?? "").localeCompare(b.expiresAt ?? ""),
  );
  return (
    <section aria-label="Batches">
      <h2>Batches (FEFO order)</h2>
      <p className="text-sm text-muted-foreground">
        Use expiry alerts to prioritize near-dated stock. Select a batch to view its
        supplier origin, receipts, and affected sales.
      </p>
      <ol>
        {ordered.map((batch) => (
          <li key={batch.id}>
            <span>
              {batch.batchNumber} · {batch.qty} · {batch.expiresAt ?? "no expiry"}
            </span>
            {onTrace ? (
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => {
                  onTrace(batch.id);
                }}
              >
                Trace batch {batch.batchNumber}
              </button>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
