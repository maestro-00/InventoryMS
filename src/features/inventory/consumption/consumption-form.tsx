import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import { useLocations } from "../locations/api/location-queries";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { fetchStock } from "../opening-stock/api/opening-stock-api";
import { fetchAdjustmentReasons } from "../adjustments/api/adjustments-api";
import {
  fetchStockVersion,
  recordConsumptionIntent,
} from "../adjustments/api/stock-intent-api";

export function ConsumptionForm() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const locations = useLocations();
  const activeLocationId = useActiveLocationId();
  const products = useQuery({
    queryKey: ["products-for-consumption"],
    queryFn: () => fetchProducts({ pageSize: 100 }),
  });
  const reasons = useQuery({
    queryKey: ["adjustment-reasons"],
    queryFn: fetchAdjustmentReasons,
  });
  const [locationOverride, setLocationOverride] = useState<string | null>(null);
  const locationId = locationOverride ?? activeLocationId;
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const draftIdentity = useMemo(
    () => ({ formKind: "internalUse" as const, recordId: "new", locationId }),
    [locationId],
  );
  const draft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ready: Boolean(session && locationId),
  });
  const [productId, setProductId] = useState(
    draft.status === "restored" && typeof draft.values?.productId === "string"
      ? draft.values.productId
      : "",
  );
  const [quantity, setQuantity] = useState(
    draft.status === "restored" && typeof draft.values?.quantity === "string"
      ? draft.values.quantity
      : "",
  );
  const [reasonCode, setReasonCode] = useState(
    draft.status === "restored" && typeof draft.values?.reason === "string"
      ? draft.values.reason
      : "PersonalUse",
  );
  const [note, setNote] = useState(
    draft.status === "restored" && typeof draft.values?.note === "string"
      ? draft.values.note
      : "",
  );
  const stockVersion = useQuery({
    queryKey: ["stock-version", locationId, productId],
    queryFn: () => fetchStockVersion(locationId, productId),
    enabled: Boolean(locationId && productId),
  });
  const stock = useQuery({
    queryKey: ["stock", locationId, productId],
    queryFn: () => fetchStock({ locationId, productId, pageSize: 200 }),
    enabled: Boolean(locationId && productId),
  });

  const submit = useMutation({
    mutationFn: () => {
      if (!locationId || !productId || !stockVersion.data)
        throw new Error("Reload stock before recording consumption.");
      return recordConsumptionIntent(
        {
          locationId,
          reasonCode,
          ...(note ? { note } : {}),
          lines: [{ productId, quantity, direction: "Decrease" }],
        },
        stockVersion.data,
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
      void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
      void queryClient.invalidateQueries({
        queryKey: ["stock-version", locationId, productId],
      });
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: ["stock-version", locationId, productId],
      });
    },
  });

  if (locations.isPending || products.isPending || reasons.isPending) {
    return <LoadingState label="Loading consumption form" />;
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Internal consumption">
      <SelectField
        label="Location"
        required
        value={locationId}
        options={(locations.data ?? []).map((location) => ({
          value: location.id,
          label: location.name,
        }))}
        onChange={(event) => {
          setLocationOverride(event.target.value);
          setProductId("");
        }}
      />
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
          draft.save({
            locationId,
            productId: event.target.value,
            quantity,
            direction: "Decrease",
            reason: reasonCode,
            note,
          });
        }}
      />
      <TextField
        label="Quantity used"
        required
        inputMode="decimal"
        hint="Enter the positive quantity used; stock will decrease by this amount."
        value={quantity}
        onChange={(event) => {
          setQuantity(event.target.value);
          draft.save({
            locationId,
            productId,
            quantity: event.target.value,
            direction: "Decrease",
            reason: reasonCode,
            note,
          });
        }}
      />
      <SelectField
        label="Reason"
        required
        value={reasonCode}
        options={(reasons.data ?? [])
          .filter((reason) => reason.code !== "Correction")
          .map((reason) => ({ value: reason.code, label: reason.name }))}
        onChange={(event) => {
          setReasonCode(event.target.value);
          draft.save({
            locationId,
            productId,
            quantity,
            direction: "Decrease",
            reason: event.target.value,
            note,
          });
        }}
      />
      <TextField
        label="Note"
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
          draft.save({
            locationId,
            productId,
            quantity,
            direction: "Decrease",
            reason: reasonCode,
            note: event.target.value,
          });
        }}
      />
      {productId ? (
        <p role="status">
          Estimated stock:{" "}
          {stock.data?.items.find(
            (item) => item.variantId == null && item.batchId == null,
          )?.qtyOnHand ?? 0}{" "}
          before and{" "}
          {Math.max(
            0,
            Number(
              stock.data?.items.find(
                (item) => item.variantId == null && item.batchId == null,
              )?.qtyOnHand ?? 0,
            ) - Number(quantity || 0),
          )}{" "}
          after. InventoryX validates availability.
        </p>
      ) : null}
      {draft.staleValues ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span>
            This saved consumption uses an earlier stock version. Review the values
            before continuing.
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const values = draft.staleValues ?? {};
              if (typeof values.productId === "string") setProductId(values.productId);
              if (typeof values.quantity === "string") setQuantity(values.quantity);
              if (typeof values.reason === "string") setReasonCode(values.reason);
              if (typeof values.note === "string") setNote(values.note);
              draft.clear();
            }}
          >
            Review saved consumption
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              draft.clear();
            }}
          >
            Discard saved consumption
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
      <Button
        type="button"
        disabled={stockVersion.isPending || submit.isPending}
        onClick={() => {
          submit.mutate();
        }}
      >
        Record consumption
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          draft.save({
            locationId,
            productId,
            quantity,
            direction: "Decrease",
            reason: reasonCode,
            note,
          })
        }
      >
        Save consumption form for later
      </Button>
      {submit.data ? <p role="status">Consumption {submit.data.status}.</p> : null}
      {toProblem(submit.error) ? (
        <ProblemSummary problem={toProblem(submit.error)} />
      ) : null}
    </section>
  );
}
