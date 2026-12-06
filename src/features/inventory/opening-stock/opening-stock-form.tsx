import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { useSession } from "../../../shared/auth/session-context";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import { OPENING_STOCK_STEP } from "../../onboarding/completion";
import { useMarkOnboardingStep } from "../../onboarding/mark-onboarding-step";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { useLocations } from "../locations/api/location-queries";
import {
  openingStockInputSchema,
  recordOpeningStock,
  fetchStock,
  type OpeningStockInput,
} from "./api/opening-stock-api";
import {
  fetchStockVersion,
  type StockIntentOutcome,
} from "../adjustments/api/stock-intent-api";

export function OpeningStockForm({ onRecorded }: { onRecorded?: () => void } = {}) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const locations = useLocations();
  const activeLocationId = useActiveLocationId();
  const markOnboardingStep = useMarkOnboardingStep();
  const products = useQuery({
    queryKey: ["opening-stock", "products"],
    queryFn: () => fetchProducts({ pageSize: 200 }),
  });

  const [locationOverride, setLocationOverride] = useState<string | null>(null);
  const locationId = locationOverride ?? activeLocationId;
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<StockIntentOutcome | null>(null);
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const draftIdentity = useMemo(
    () => ({ formKind: "openingStock" as const, recordId: "new", locationId }),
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

  const mutation = useMutation({
    mutationFn: (input: OpeningStockInput) => {
      if (!stockVersion.data)
        throw new Error("Reload stock before recording the opening quantity.");
      return recordOpeningStock(input, stockVersion.data);
    },
    onSuccess: (result) => {
      draft.clear();
      setOutcome(result);
      void queryClient.invalidateQueries({ queryKey: ["stock"] });
      void queryClient.invalidateQueries({
        queryKey: ["stock-version", locationId, productId],
      });
      markOnboardingStep(OPENING_STOCK_STEP);
      onRecorded?.();
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: ["stock-version", locationId, productId],
      });
    },
  });

  const locationName =
    locations.data?.find((location) => location.id === locationId)?.name ?? "";

  // Keep the success panel mounted even if locations/products refetch flips
  // isPending (Firefox was losing the Applied status mid-assertion).
  if (outcome) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="status">
          {outcome.status} — opening stock recorded at {locationName}.
        </p>
        <Button
          type="button"
          onClick={() => {
            setOutcome(null);
            setQuantity("");
          }}
        >
          Record another opening quantity
        </Button>
      </div>
    );
  }

  if (locations.isLoading || products.isLoading) {
    return <LoadingState label="Loading locations and products" />;
  }

  const locationOptions = [
    { value: "", label: "Select a location" },
    ...(locations.data ?? []).map((location) => ({
      value: location.id,
      label: location.name,
    })),
  ];
  const productOptions = [
    { value: "", label: "Select a product" },
    ...(products.data?.items ?? []).map((product) => ({
      value: product.id,
      label: product.name,
    })),
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const parsed = openingStockInputSchema.safeParse({
      locationId,
      reasonCode: "Correction",
      note: "Opening stock",
      lines: [{ productId, qtyDelta: quantity }],
    });
    if (!parsed.success) {
      setClientErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setClientErrors([]);
    if (!stockVersion.data) {
      setClientErrors(["Reload the current stock version before submitting."]);
      return;
    }
    mutation.mutate(parsed.data);
  }

  const problem = toProblem(mutation.error);
  const currentStock = Number(
    stock.data?.items.find((item) => item.variantId == null && item.batchId == null)
      ?.qtyOnHand ?? 0,
  );

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      {clientErrors.length > 0 ? (
        <ProblemSummary
          key={clientErrors.join("|")}
          messages={clientErrors}
          title="Check the opening quantity"
        />
      ) : null}
      {problem ? <ProblemSummary problem={problem} /> : null}

      <SelectField
        label="Location"
        required
        options={locationOptions}
        value={locationId}
        onChange={(event) => {
          setLocationOverride(event.target.value);
          setProductId("");
        }}
      />
      <SelectField
        label="Product"
        required
        options={productOptions}
        value={productId}
        onChange={(event) => {
          setProductId(event.target.value);
          draft.save({
            locationId,
            productId: event.target.value,
            quantity,
            direction: "Increase",
            reason: "Correction",
            note: "Opening stock",
          });
        }}
      />
      <TextField
        label="Opening quantity"
        required
        inputMode="decimal"
        hint="Enter the positive counted units on hand today. InventoryX records this as an increase and validates the current stock version."
        value={quantity}
        onChange={(event) => {
          setQuantity(event.target.value);
          draft.save({
            locationId,
            productId,
            quantity: event.target.value,
            direction: "Increase",
            reason: "Correction",
            note: "Opening stock",
          });
        }}
      />
      {productId ? (
        <p role="status">
          Estimated stock: {currentStock} before and{" "}
          {currentStock + Number(quantity || 0)} after. InventoryX validates the final
          stock.
        </p>
      ) : null}
      {draft.staleValues ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span>
            This saved opening quantity uses an earlier stock version. Review it before
            continuing.
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const values = draft.staleValues ?? {};
              if (typeof values.productId === "string") setProductId(values.productId);
              if (typeof values.quantity === "string") setQuantity(values.quantity);
              draft.clear();
            }}
          >
            Review saved opening quantity
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              draft.clear();
            }}
          >
            Discard saved opening quantity
          </Button>
        </div>
      ) : null}
      {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}

      <Button
        type="submit"
        disabled={mutation.isPending || !stockVersion.data || draft.status === "stale"}
        aria-busy={mutation.isPending}
      >
        Record opening stock
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          draft.save({
            locationId,
            productId,
            quantity,
            direction: "Increase",
            reason: "Correction",
            note: "Opening stock",
          })
        }
      >
        Save opening quantity for later
      </Button>
    </form>
  );
}
