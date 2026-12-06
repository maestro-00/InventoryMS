import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { fetchReorderSuggestions } from "../../inventory/alerts/api/alerts-api";
import { applyReorderSuggestions } from "../api/purchasing-api";
import { Button } from "../../../shared/ui/button";
import { SelectField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { formatGhanaMoney } from "../../../shared/money/decimal";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";

export function CreateOrdersFromReorder({
  locations,
}: {
  locations: Array<{ id: string; name: string }>;
}) {
  const queryClient = useQueryClient();
  const [locationId, setLocationId] = useState("");
  const [selectionOverride, setSelectionOverride] = useState<Record<
    string,
    boolean
  > | null>(null);
  const effectiveLocationId = locationId || locations[0]?.id || "";
  const session = sessionManager.getSnapshot();
  const scope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: effectiveLocationId,
    }),
    [session?.userId, session?.tenantId, effectiveLocationId],
  );
  const identity = useMemo(
    () => ({
      formKind: "reorderSelection" as const,
      recordId: "reorder-selection",
      locationId: effectiveLocationId,
    }),
    [effectiveLocationId],
  );
  const draft = useSessionFormDraft({
    scope,
    identity,
    ready: Boolean(
      session &&
      effectiveLocationId &&
      (!session.locationScope.length ||
        session.locationScope.includes(effectiveLocationId)),
    ),
  });

  const suggestions = useQuery({
    queryKey: ["reorder-suggestions", effectiveLocationId],
    queryFn: () => fetchReorderSuggestions(effectiveLocationId || undefined),
    enabled: Boolean(effectiveLocationId),
  });
  const restoredSelection = useMemo(() => {
    const restored = draft.values;
    if (
      restored?.locationId !== effectiveLocationId ||
      !Array.isArray(restored.selections)
    )
      return {};
    const keys = new Set(
      (suggestions.data ?? []).map(
        (item) => `${item.productId}:${item.supplierId ?? ""}`,
      ),
    );
    const safeSelection: Record<string, boolean> = {};
    for (const entry of restored.selections) {
      if (typeof entry === "string" && keys.has(entry)) safeSelection[entry] = true;
    }
    return safeSelection;
  }, [draft.values, effectiveLocationId, suggestions.data]);
  const selected = selectionOverride ?? restoredSelection;
  const setSelected = setSelectionOverride;
  const apply = useMutation({
    mutationFn: applyReorderSuggestions,
    onSuccess: async () => {
      draft.clear();
      setSelected({});
      await queryClient.invalidateQueries({ queryKey: ["purchasing", "orders"] });
    },
  });
  const problem = toProblem(apply.error ?? suggestions.error);
  const selections = (suggestions.data ?? []).flatMap((item) => {
    if (!item.supplierId || !selected[`${item.productId}:${item.supplierId}`]) {
      return [];
    }
    return [
      {
        productId: item.productId,
        supplierId: item.supplierId,
        qty: Number(item.suggestedQty),
        unitCost: Number(item.unitCost),
      },
    ];
  });

  return (
    <section aria-label="Create orders from reorder" className="space-y-4">
      <h2>Reorder into draft POs</h2>
      <p className="text-sm text-muted-foreground">
        Select reorder suggestions to create draft orders for their suppliers.
      </p>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {draft.status === "restored" ? (
        <p role="status">Recovered selected reorder suggestions.</p>
      ) : null}
      {draft.status === "stale" ? (
        <div role="alert">
          <p>{draft.storageWarning}</p>
          <Button type="button" variant="outline" onClick={draft.clear}>
            Discard stale selection
          </Button>
        </div>
      ) : null}
      {draft.storageWarning && draft.status === "unavailable" ? (
        <p role="status">{draft.storageWarning}</p>
      ) : null}
      <SelectField
        label="Deliver to location"
        value={effectiveLocationId}
        options={locations.map((location) => ({
          value: location.id,
          label: location.name,
        }))}
        onChange={(event) => {
          setLocationId(event.target.value);
          setSelected({});
          draft.clear();
        }}
      />
      {suggestions.isSuccess && suggestions.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No reorder suggestions for this location.
        </p>
      ) : null}
      <ul className="space-y-2">
        {(suggestions.data ?? []).map((item) => {
          const supplierId = item.supplierId ?? "";
          const key = `${item.productId}:${supplierId}`;
          return (
            <li key={key}>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(selected[key])}
                  disabled={!item.supplierId}
                  onChange={(event) => {
                    setSelected((current) => ({
                      ...current,
                      [key]: event.target.checked,
                    }));
                    draft.save({
                      locationId: effectiveLocationId,
                      selections: Object.entries({
                        ...selected,
                        [key]: event.target.checked,
                      })
                        .filter(([, checked]) => checked)
                        .map(([selectedKey]) => selectedKey),
                    });
                  }}
                />
                <span>
                  {item.productName} via {item.supplierName ?? "supplier"} · suggest{" "}
                  {item.suggestedQty} @ {formatGhanaMoney(item.unitCost)}
                  {!item.supplierId ? " · Add a supplier to use this suggestion" : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        disabled={apply.isPending || suggestions.isPending || selections.length === 0}
        onClick={() => {
          apply.mutate({ deliverToLocationId: effectiveLocationId, selections });
        }}
      >
        Create orders from selected suggestions
      </Button>
      {apply.data?.length ? (
        <p>{apply.data.length} draft purchase order(s) created.</p>
      ) : null}
    </section>
  );
}
