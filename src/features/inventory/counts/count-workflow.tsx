import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { hasPermission } from "../../../shared/auth/access-policy";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { useLocations } from "../locations/api/location-queries";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { CountScanner } from "./count-scanner";
import {
  approveStockCount,
  fetchStockCountLines,
  listStockCounts,
  openStockCount,
  rejectStockCount,
  submitStockCount,
  updateCountLines,
  type StockCountRecord,
} from "./api/counts-api";

export function CountWorkflow({
  initialCount,
  initialEtag,
}: {
  initialCount?: StockCountRecord;
  initialEtag?: string;
} = {}) {
  const { session } = useSession();
  const canApprove = hasPermission(session, "ApproveAdjustments");
  const queryClient = useQueryClient();
  const locations = useLocations();
  const activeLocationId = useActiveLocationId();
  const products = useQuery({
    queryKey: ["products-for-count"],
    queryFn: () => fetchProducts({ pageSize: 100 }),
  });
  const [locationOverride, setLocationOverride] = useState<string | null>(
    initialCount?.locationId ?? null,
  );
  const locationId = locationOverride ?? activeLocationId;
  const [scope, setScope] = useState<"Full" | "Cycle" | "Spot">(
    initialCount?.scope === "Full" || initialCount?.scope === "Cycle"
      ? initialCount.scope
      : "Spot",
  );
  const [productId, setProductId] = useState("");
  const [count, setCount] = useState<StockCountRecord | null>(initialCount ?? null);
  const [etag, setEtag] = useState<string | undefined>(initialEtag);
  const [linePage, setLinePage] = useState(1);
  const [scanBarcode, setScanBarcode] = useState<string | undefined>();
  const [lineSearch, setLineSearch] = useState("");
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [localDirtyLines, setLocalDirtyLines] = useState<Record<string, string>>({});
  const [reviewerReason, setReviewerReason] = useState("");
  const openKey = useRef<string | null>(null);
  const decisionKey = useRef<string | null>(null);
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: count?.locationId ?? locationId,
    }),
    [session?.userId, session?.tenantId, count?.locationId, locationId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "countLines" as const,
      recordId: count?.id ?? "new",
      locationId: count?.locationId ?? locationId,
    }),
    [count?.id, count?.locationId, locationId],
  );
  const countDraft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ...(etag ? { baseVersion: etag } : {}),
    ready: Boolean(session && count && etag),
  });
  const dirtyValue = countDraft.values?.dirtyLines;
  const restoredDirtyLines =
    typeof dirtyValue === "object" && dirtyValue !== null && !Array.isArray(dirtyValue)
      ? (dirtyValue as Record<string, string>)
      : {};
  const dirtyLines = { ...restoredDirtyLines, ...localDirtyLines };

  const savedCounts = useQuery({
    queryKey: ["stock-counts", locationId],
    queryFn: () => listStockCounts({ locationId, page: 1, pageSize: 20 }),
    enabled: Boolean(locationId),
  });
  const lines = useQuery({
    queryKey: ["stock-count-lines", count?.id, linePage, scanBarcode, lineSearch],
    queryFn: () => {
      if (!count) throw new Error("Open or select a count first.");
      return fetchStockCountLines(count.id, {
        page: scanBarcode ? 1 : linePage,
        pageSize: 50,
        ...(scanBarcode ? { barcode: scanBarcode } : {}),
        ...(!scanBarcode && lineSearch.trim() ? { search: lineSearch.trim() } : {}),
      });
    },
    enabled: Boolean(count?.id),
  });

  const open = useMutation({
    mutationFn: () => {
      openKey.current ??= crypto.randomUUID();
      return openStockCount(
        {
          locationId,
          scope,
          productIds: scope === "Spot" && productId ? [productId] : [],
        },
        openKey.current,
      );
    },
    onSuccess: (result) => {
      setCount(result.count);
      setEtag(result.etag);
      setLocalDirtyLines({});
      setLinePage(1);
      setScanBarcode(undefined);
      setLineSearch("");
      setSelectedLineId(null);
      openKey.current = null;
      void queryClient.invalidateQueries({ queryKey: ["stock-counts", locationId] });
    },
  });

  const saveLines = useMutation({
    mutationFn: () => {
      if (!count || !etag) throw new Error("Reload this count before saving.");
      const entries = Object.entries(dirtyLines);
      if (!entries.length)
        throw new Error("Enter at least one count quantity before saving.");
      return updateCountLines(
        count.id,
        {
          lines: entries.map(([lineId, countedQty]) => ({ lineId, countedQty })),
        },
        etag,
      );
    },
    onSuccess: (result) => {
      setCount(result.count);
      setEtag(result.etag);
      setLocalDirtyLines({});
      countDraft.clear();
      setScanBarcode(undefined);
      void queryClient.invalidateQueries({
        queryKey: ["stock-count-lines", count?.id],
      });
    },
  });

  const submit = useMutation({
    mutationFn: () => {
      if (!count || !etag) throw new Error("Reload this count before submitting.");
      return submitStockCount(count.id, etag);
    },
    onSuccess: (next) => {
      setCount(next.count);
      setEtag(next.etag);
      setLocalDirtyLines({});
      countDraft.clear();
      void queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
      void queryClient.invalidateQueries({ queryKey: ["stock-counts", locationId] });
    },
  });

  const decide = useMutation({
    mutationFn: (action: "approve" | "reject") => {
      if (!count || !etag) throw new Error("Reload this count before reviewing it.");
      if (!reviewerReason.trim()) throw new Error("Enter a reviewer reason first.");
      if (action === "reject") return rejectStockCount(count.id, reviewerReason, etag);
      decisionKey.current ??= crypto.randomUUID();
      return approveStockCount(count.id, reviewerReason, etag, decisionKey.current);
    },
    onSuccess: (next) => {
      setCount(next.count);
      setEtag(next.etag);
      setLocalDirtyLines({});
      countDraft.clear();
      decisionKey.current = null;
      void queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
      void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
      void queryClient.invalidateQueries({ queryKey: ["stock-counts", locationId] });
    },
  });

  if (locations.isPending || products.isPending || savedCounts.isPending) {
    return <LoadingState label="Loading count form" />;
  }

  return (
    <section className="flex flex-col gap-4" aria-label="Stock counts">
      <SelectField
        label="Location"
        required
        value={locationId}
        options={(locations.data ?? []).map((location) => ({
          value: location.id,
          label: location.name,
        }))}
        onChange={(event) => {
          const nextLocationId = event.target.value;
          countDraft.guard(() => {
            setLocationOverride(nextLocationId);
            setCount(null);
            setLocalDirtyLines({});
          });
        }}
      />
      <SelectField
        label="Count scope"
        required
        value={scope}
        options={[
          { value: "Full", label: "Full" },
          { value: "Cycle", label: "Cycle" },
          { value: "Spot", label: "Spot" },
        ]}
        onChange={(event) => {
          setScope(event.target.value as "Full" | "Cycle" | "Spot");
        }}
      />
      {scope === "Spot" ? (
        <SelectField
          label="Product"
          required
          value={productId}
          options={(products.data?.items ?? []).map((product) => ({
            value: product.id,
            label: product.name,
          }))}
          onChange={(event) => {
            setProductId(event.target.value);
          }}
        />
      ) : null}
      <Button
        type="button"
        onClick={() => {
          open.mutate();
        }}
      >
        Open count
      </Button>

      {savedCounts.data?.items.length ? (
        <div className="flex flex-col gap-2" aria-label="Saved counts">
          <h2 className="font-semibold">Saved counts</h2>
          {savedCounts.data.items.map((item) => (
            <Link
              key={item.id}
              className="rounded-md border px-3 py-2"
              to="/inventory/counts/$countId"
              params={{ countId: item.id }}
            >
              Reopen {item.scope.toLowerCase()} count · {item.countedLines}/
              {item.totalLines} counted · {item.status}
            </Link>
          ))}
        </div>
      ) : null}

      {count ? (
        <div className="flex flex-col gap-3 rounded-md border p-3">
          <p>
            {count.scope} count · {count.status}
          </p>
          {countDraft.status === "stale" ? (
            <div role="alert" className="rounded-md border p-3">
              <p>
                Saved quantities use an older count version. Review the current lines
                before re-entering them.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  countDraft.clear();
                }}
              >
                Discard old quantities
              </Button>
            </div>
          ) : null}
          {countDraft.storageWarning ? (
            <p role="status">{countDraft.storageWarning}</p>
          ) : null}
          <p role="status">
            {count.countedLines} of {count.totalLines} lines counted
          </p>
          {count.uncountedExamples.length ? (
            <p>
              Some items still need counting, including{" "}
              {count.uncountedExamples.map((item) => item.productName).join(", ")}.
            </p>
          ) : null}
          <CountScanner
            onScan={(barcode) => {
              setScanBarcode(barcode);
              setLineSearch("");
              setLinePage(1);
              setSelectedLineId(null);
            }}
          />
          <TextField
            label="Search count lines"
            value={lineSearch}
            onChange={(event) => {
              setLineSearch(event.target.value);
              setScanBarcode(undefined);
              setLinePage(1);
            }}
          />
          {lines.isFetching ? <LoadingState label="Searching count lines" /> : null}
          {lines.data?.items.length ? (
            <>
              <SelectField
                label="Count line"
                required
                value={selectedLineId ?? lines.data.items[0]?.id ?? ""}
                options={lines.data.items.map((line) => ({
                  value: line.id,
                  label: [
                    line.productName ?? line.productId,
                    line.variantSku,
                    line.batchNumber,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                }))}
                onChange={(event) => {
                  setSelectedLineId(event.target.value);
                }}
              />
              {lines.data.items.map((line) => (
                <div key={line.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    {line.productName ?? line.productId}
                    {line.variantSku ? ` · ${line.variantSku}` : ""}
                    {line.batchNumber ? ` · batch ${line.batchNumber}` : ""}
                  </span>
                  <span>Expected {line.expectedQty}</span>
                  <TextField
                    label={`Counted quantity for ${line.productName ?? line.productId}`}
                    inputMode="decimal"
                    data-barcode-capture=""
                    value={dirtyLines[line.id] ?? line.countedQty ?? ""}
                    disabled={
                      Object.keys(dirtyLines).length >= 200 &&
                      dirtyLines[line.id] === undefined
                    }
                    onChange={(event) => {
                      const nextDirtyLines = {
                        ...dirtyLines,
                        [line.id]: event.target.value,
                      };
                      setLocalDirtyLines(nextDirtyLines);
                      countDraft.save({
                        countId: count.id,
                        baseVersion: etag,
                        dirtyLines: nextDirtyLines,
                      });
                    }}
                  />
                  {line.countedQty != null ? (
                    <span>Variance {line.varianceQty}</span>
                  ) : null}
                </div>
              ))}
              {!scanBarcode ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={linePage <= 1}
                    onClick={() => {
                      setLinePage((page) => page - 1);
                    }}
                  >
                    Previous lines
                  </Button>
                  <span>
                    Page {lines.data.page} of {lines.data.totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!lines.data.hasNext}
                    onClick={() => {
                      setLinePage((page) => page + 1);
                    }}
                  >
                    Next lines
                  </Button>
                </div>
              ) : null}
              {scanBarcode ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setScanBarcode(undefined);
                  }}
                >
                  Return to count page
                </Button>
              ) : null}
            </>
          ) : (
            <p>
              No count line matches this scan. Try another barcode or search the list.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              saveLines.mutate();
            }}
            disabled={!Object.keys(dirtyLines).length}
          >
            Save counted lines
          </Button>
          {Object.keys(dirtyLines).length === 200 ? (
            <p role="status">
              Save these 200 lines before entering quantities on another page.
            </p>
          ) : null}
          <Button
            type="button"
            onClick={() => {
              submit.mutate();
            }}
            disabled={
              (count.status !== "Open" && count.status !== "Counting") ||
              Object.keys(dirtyLines).length > 0
            }
          >
            Submit count
          </Button>
          {Object.keys(dirtyLines).length > 0 ? (
            <p>Save your edited quantities before submitting the full count.</p>
          ) : null}
          {count.status === "AwaitingApproval" && canApprove ? (
            <>
              <TextField
                label="Reviewer reason"
                required
                value={reviewerReason}
                onChange={(event) => {
                  setReviewerReason(event.target.value);
                }}
              />
              <span className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    decide.mutate("approve");
                  }}
                >
                  Approve count
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    decide.mutate("reject");
                  }}
                >
                  Reject count
                </Button>
              </span>
            </>
          ) : null}
        </div>
      ) : null}

      {[
        open.error,
        saveLines.error,
        submit.error,
        decide.error,
        lines.error,
        savedCounts.error,
      ].map((error, index) => {
        const problem = toProblem(error);
        return problem ? <ProblemSummary key={index} problem={problem} /> : null;
      })}
    </section>
  );
}
