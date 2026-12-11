import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { useSession } from "../../../shared/auth/session-context";
import { hasPermission } from "../../../shared/auth/access-policy";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { LoadingState } from "../../../shared/ui/states/ui-state";
import { useLocations } from "../locations/api/location-queries";
import { fetchProducts } from "../../catalogue/products/api/products-api";
import { fetchStock } from "../opening-stock/api/opening-stock-api";
import {
  approveAdjustment,
  fetchAdjustmentReasons,
  rejectAdjustment,
} from "./api/adjustments-api";
import { fetchStockVersion, recordStockIntent } from "./api/stock-intent-api";

export function AdjustmentForm() {
  const { session } = useSession();
  const canApprove = hasPermission(session, "ApproveAdjustments");
  const queryClient = useQueryClient();
  const locations = useLocations();
  const activeLocationId = useActiveLocationId();
  const products = useQuery({
    queryKey: ["products-for-adjustment"],
    queryFn: () => fetchProducts({ pageSize: 100 }),
  });
  const reasons = useQuery({
    queryKey: ["adjustment-reasons"],
    queryFn: fetchAdjustmentReasons,
  });

  const [locationOverride, setLocationOverride] = useState<string | null>(null);
  const locationId = locationOverride ?? activeLocationId;
  const [pendingId, setPendingId] = useState<string | null>(null);
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const draftIdentity = useMemo(
    () => ({ formKind: "stockAdjustment" as const, recordId: "new", locationId }),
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
  const [direction, setDirection] = useState<"Increase" | "Decrease">(
    draft.status === "restored" &&
      (draft.values?.direction === "Increase" || draft.values?.direction === "Decrease")
      ? draft.values.direction
      : "Increase",
  );
  const [reasonCode, setReasonCode] = useState(
    draft.status === "restored" && typeof draft.values?.reason === "string"
      ? draft.values.reason
      : "Correction",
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
  const saveDraft = (values: Record<string, unknown>) =>
    draft.save({
      ...values,
      ...(typeof draft.values?.baseVersion === "string"
        ? { baseVersion: draft.values.baseVersion }
        : stockVersion.data
          ? { baseVersion: stockVersion.data }
          : {}),
    });

  useEffect(() => {
    if (
      !productId ||
      !stockVersion.data ||
      typeof draft.values?.baseVersion === "string"
    )
      return;
    draft.save({
      locationId,
      productId,
      quantity,
      direction,
      reason: reasonCode,
      note,
      baseVersion: stockVersion.data,
    });
  }, [
    draft,
    draft.save,
    draft.values?.baseVersion,
    direction,
    locationId,
    note,
    productId,
    quantity,
    reasonCode,
    stockVersion.data,
  ]);

  const submit = useMutation({
    mutationFn: () => {
      if (!locationId || !productId || !stockVersion.data)
        throw new Error("Reload stock before submitting this adjustment.");
      return recordStockIntent(
        {
          locationId,
          reasonCode,
          ...(note ? { note } : {}),
          lines: [{ productId, quantity, direction }],
        },
        stockVersion.data,
      );
    },
    onSuccess: (result) => {
      if (result.status === "PendingApproval" && result.adjustmentId) {
        setPendingId(result.adjustmentId);
      } else {
        setPendingId(null);
        void queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
        void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
        void queryClient.invalidateQueries({
          queryKey: ["stock-version", locationId, productId],
        });
      }
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: ["stock-version", locationId, productId],
      });
    },
  });

  const decide = useMutation({
    mutationFn: (action: "approve" | "reject") => {
      if (!pendingId) throw new Error("No pending adjustment");
      return action === "approve"
        ? approveAdjustment(pendingId)
        : rejectAdjustment(pendingId);
    },
    onSuccess: () => {
      setPendingId(null);
      void queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
      void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
    },
  });

  if (locations.isPending || products.isPending || reasons.isPending) {
    return <LoadingState label="Loading adjustment form" />;
  }

  const currentStock = Number(
    stock.data?.items.find((item) => item.variantId == null && item.batchId == null)
      ?.qtyOnHand ?? 0,
  );
  const nextStock =
    currentStock +
    (direction === "Increase" ? Number(quantity || 0) : -Number(quantity || 0));
  const savedBaseVersion = draft.values?.baseVersion;
  const staleValues =
    draft.staleValues ??
    (draft.values &&
    typeof savedBaseVersion === "string" &&
    stockVersion.data &&
    savedBaseVersion !== stockVersion.data
      ? draft.values
      : null);
  return (
    <section className="flex flex-col gap-3" aria-label="Stock adjustment">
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
            direction,
            reason: reasonCode,
            note,
          });
        }}
      />
      <TextField
        label="Quantity"
        required
        inputMode="decimal"
        hint="Enter a positive quantity. Choose whether stock should increase or decrease."
        value={quantity}
        onChange={(event) => {
          setQuantity(event.target.value);
          saveDraft({
            locationId,
            productId,
            quantity: event.target.value,
            direction,
            reason: reasonCode,
            note,
          });
        }}
      />
      <SelectField
        label="Direction"
        required
        value={direction}
        options={[
          { value: "Increase", label: "Increase stock" },
          { value: "Decrease", label: "Decrease stock" },
        ]}
        onChange={(event) => {
          const next = event.target.value as "Increase" | "Decrease";
          setDirection(next);
          saveDraft({
            locationId,
            productId,
            quantity,
            direction: next,
            reason: reasonCode,
            note,
          });
        }}
      />
      <SelectField
        label="Reason"
        required
        value={reasonCode}
        options={(reasons.data ?? []).map((reason) => ({
          value: reason.code,
          label: reason.name,
        }))}
        onChange={(event) => {
          setReasonCode(event.target.value);
          saveDraft({
            locationId,
            productId,
            quantity,
            direction,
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
          saveDraft({
            locationId,
            productId,
            quantity,
            direction,
            reason: reasonCode,
            note: event.target.value,
          });
        }}
      />
      {productId ? (
        <p role="status">
          Estimated stock: {currentStock} before and {nextStock} after. InventoryX
          validates the final stock.
        </p>
      ) : null}
      {staleValues ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span>
            This saved adjustment uses an earlier stock version. Review the values
            before continuing.
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const values = staleValues;
              if (typeof values.productId === "string") setProductId(values.productId);
              if (typeof values.quantity === "string") setQuantity(values.quantity);
              if (values.direction === "Increase" || values.direction === "Decrease")
                setDirection(values.direction);
              if (typeof values.reason === "string") setReasonCode(values.reason);
              if (typeof values.note === "string") setNote(values.note);
              draft.clear();
            }}
          >
            Review saved adjustment
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              draft.clear();
            }}
          >
            Discard saved adjustment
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
        Submit adjustment
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          saveDraft({
            locationId,
            productId,
            quantity,
            direction,
            reason: reasonCode,
            note,
          })
        }
      >
        Save adjustment form for later
      </Button>
      {pendingId ? <p role="status">Adjustment pending approval.</p> : null}
      {submit.data?.status === "Applied" || decide.data?.status === "Applied" ? (
        <p role="status">Adjustment applied.</p>
      ) : null}
      {pendingId && canApprove ? (
        <span className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => {
              decide.mutate("approve");
            }}
          >
            Approve adjustment
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              decide.mutate("reject");
            }}
          >
            Reject adjustment
          </Button>
        </span>
      ) : null}
      {toProblem(submit.error) ? (
        <ProblemSummary problem={toProblem(submit.error)} />
      ) : null}
      {toProblem(decide.error) ? (
        <ProblemSummary problem={toProblem(decide.error)} />
      ) : null}
    </section>
  );
}
