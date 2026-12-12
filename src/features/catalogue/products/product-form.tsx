import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { AppProblem } from "../../../shared/api/errors/app-problem";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { PRODUCT_STEP } from "../../onboarding/completion";
import { useMarkOnboardingStep } from "../../onboarding/mark-onboarding-step";
import {
  useCategories,
  useCategoryMutations,
} from "../categories/api/category-queries";
import { flattenCategories } from "../categories/category-tree";
import { useSession } from "../../../shared/auth/session-context";
import { hasPermission } from "../../../shared/auth/access-policy";
import { useActiveLocationId } from "../../../shared/location/use-active-location";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { BatchProductFields } from "./batch-product-fields";
import {
  createProduct,
  fetchTaxTreatments,
  productInputSchema,
  TRACKING_MODES,
  type ProductRecord,
  type ProductInput,
  type TrackingMode,
  updateProduct,
} from "./api/products-api";

interface VariantDraft {
  attributeValues: Record<string, string>;
  sku: string;
}

function fieldError(problem: AppProblem | null, field: string): string | undefined {
  if (!problem) return undefined;
  const key = Object.keys(problem.fieldErrors).find(
    (candidate) => candidate.toLowerCase() === field.toLowerCase(),
  );
  return key ? problem.fieldErrors[key]?.join(" ") : undefined;
}

function parseAttributes(raw: string): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

export function ProductForm({
  onCreated,
  onClose,
  initialProduct,
  etag,
}: {
  onCreated: (product: ProductRecord) => void;
  onClose: () => void;
  initialProduct?: ProductRecord;
  etag?: string;
}) {
  const categories = useCategories();
  const categoryMutations = useCategoryMutations();
  const taxTreatments = useQuery({
    queryKey: ["tax-treatments"],
    queryFn: fetchTaxTreatments,
  });

  const [name, setName] = useState(initialProduct?.name ?? "");
  const [description, setDescription] = useState(initialProduct?.description ?? "");
  const [sku, setSku] = useState(initialProduct?.sku ?? "");
  const [barcode, setBarcode] = useState(initialProduct?.barcode ?? "");
  const [sellingPrice, setSellingPrice] = useState(initialProduct?.sellingPrice ?? "");
  const [costPrice, setCostPrice] = useState(initialProduct?.costPrice ?? "");
  const [categoryId, setCategoryId] = useState(initialProduct?.categoryId ?? "");
  const [showCategoryCreator, setShowCategoryCreator] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [taxTreatmentCode, setTaxTreatmentCode] = useState(
    initialProduct?.taxTreatmentCode ?? "",
  );
  const [trackingMode, setTrackingMode] = useState<TrackingMode>(
    (initialProduct?.trackingMode as TrackingMode | undefined) ?? "Simple",
  );
  const [attributesRaw, setAttributesRaw] = useState(
    initialProduct?.variantAttributes.join(", ") ?? "",
  );
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const { session } = useSession();
  const canViewProfit = session ? hasPermission(session, "ViewProfit") : false;
  const activeLocationId = useActiveLocationId();
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId: activeLocationId,
    }),
    [session?.userId, session?.tenantId, activeLocationId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "product" as const,
      recordId: initialProduct?.id ?? "new",
      locationId: activeLocationId,
    }),
    [initialProduct?.id, activeLocationId],
  );
  const draft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ...(etag ? { baseVersion: etag } : {}),
    ready: Boolean(session && activeLocationId),
  });
  const { save: saveDraft, clear: clearDraft } = draft;
  const { status: draftStatus, values: draftValues } = draft;

  const queryClient = useQueryClient();
  const markOnboardingStep = useMarkOnboardingStep();
  const mutation = useMutation({
    mutationFn: (input: ProductInput) =>
      initialProduct
        ? updateProduct(initialProduct.id, input, etag)
        : createProduct(input),
    onSuccess: (product) => {
      void queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[0] === "products" || query.queryKey[0] === "pos-products",
      });
      clearDraft();
      if (!initialProduct) markOnboardingStep(PRODUCT_STEP);
      onCreated(product);
    },
  });

  const dirty =
    name !== (initialProduct?.name ?? "") ||
    description !== (initialProduct?.description ?? "") ||
    sku !== (initialProduct?.sku ?? "") ||
    barcode !== (initialProduct?.barcode ?? "") ||
    sellingPrice !== (initialProduct?.sellingPrice ?? "") ||
    (canViewProfit && costPrice !== (initialProduct?.costPrice ?? "")) ||
    categoryId !== (initialProduct?.categoryId ?? "") ||
    taxTreatmentCode !== (initialProduct?.taxTreatmentCode ?? "") ||
    trackingMode !==
      ((initialProduct?.trackingMode as TrackingMode | undefined) ?? "Simple") ||
    attributesRaw !== (initialProduct?.variantAttributes.join(", ") ?? "") ||
    variants.length > 0;
  const resetForm = useCallback(() => {
    setName(initialProduct?.name ?? "");
    setDescription(initialProduct?.description ?? "");
    setSku(initialProduct?.sku ?? "");
    setBarcode(initialProduct?.barcode ?? "");
    setSellingPrice(initialProduct?.sellingPrice ?? "");
    setCostPrice(initialProduct?.costPrice ?? "");
    setCategoryId(initialProduct?.categoryId ?? "");
    setTaxTreatmentCode(initialProduct?.taxTreatmentCode ?? "");
    setTrackingMode(
      (initialProduct?.trackingMode as TrackingMode | undefined) ?? "Simple",
    );
    setAttributesRaw(initialProduct?.variantAttributes.join(", ") ?? "");
    setVariants([]);
    setClientErrors([]);
    mutation.reset();
  }, [initialProduct, mutation]);

  const [draftHydrated, setDraftHydrated] = useState(false);
  useEffect(() => {
    if (draftStatus === "waiting" || draftHydrated) return;
    if (draftStatus === "restored" && draftValues && !dirty) {
      const values = draftValues;
      // Hydrate controlled fields from the identity-scoped session draft.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(
        typeof values["name"] === "string"
          ? values["name"]
          : (initialProduct?.name ?? ""),
      );
      setDescription(
        typeof values["description"] === "string"
          ? values["description"]
          : (initialProduct?.description ?? ""),
      );
      setSku(
        typeof values["sku"] === "string" ? values["sku"] : (initialProduct?.sku ?? ""),
      );
      setBarcode(
        typeof values["barcode"] === "string"
          ? values["barcode"]
          : (initialProduct?.barcode ?? ""),
      );
      setSellingPrice(
        typeof values["salePrice"] === "string"
          ? values["salePrice"]
          : (initialProduct?.sellingPrice ?? ""),
      );
      if (canViewProfit)
        setCostPrice(
          typeof values["costPrice"] === "string"
            ? values["costPrice"]
            : (initialProduct?.costPrice ?? ""),
        );
      setCategoryId(
        typeof values["categoryId"] === "string"
          ? values["categoryId"]
          : (initialProduct?.categoryId ?? ""),
      );
      setTaxTreatmentCode(
        typeof values["taxRate"] === "string"
          ? values["taxRate"]
          : (initialProduct?.taxTreatmentCode ?? ""),
      );
      if (
        values["trackInventory"] === "Simple" ||
        values["trackInventory"] === "Variant" ||
        values["trackInventory"] === "Batch"
      )
        setTrackingMode(values["trackInventory"]);
      if (
        typeof values["variantOptions"] === "object" &&
        values["variantOptions"] !== null
      ) {
        const variantOptions = values["variantOptions"] as {
          attributesRaw?: unknown;
          variants?: unknown;
        };
        if (typeof variantOptions.attributesRaw === "string")
          setAttributesRaw(variantOptions.attributesRaw);
        if (Array.isArray(variantOptions.variants))
          setVariants(variantOptions.variants as VariantDraft[]);
      }
    }
    setDraftHydrated(true);
  }, [canViewProfit, draftStatus, draftValues, draftHydrated, initialProduct, dirty]);

  useEffect(() => {
    if (!draftHydrated || !dirty) return;
    saveDraft({
      name,
      description,
      sku,
      barcode,
      categoryId,
      unit: "Each",
      salePrice: sellingPrice,
      ...(canViewProfit ? { costPrice } : {}),
      taxRate: taxTreatmentCode,
      trackInventory: trackingMode,
      variantOptions: { attributesRaw, variants },
    });
  }, [
    attributesRaw,
    barcode,
    canViewProfit,
    categoryId,
    costPrice,
    description,
    saveDraft,
    draftHydrated,
    dirty,
    name,
    sku,
    sellingPrice,
    taxTreatmentCode,
    trackingMode,
    variants,
  ]);

  const attributes = parseAttributes(attributesRaw);

  const categoryOptions = [
    { value: "", label: "No category" },
    ...flattenCategories(categories.data ?? []).map((category) => ({
      value: category.id,
      label: `${"— ".repeat(category.depth)}${category.name}`,
    })),
  ];
  const taxOptions = [
    { value: "", label: "No tax treatment" },
    ...(taxTreatments.data ?? []).map((treatment) => ({
      value: treatment.code,
      label: treatment.name,
    })),
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const parsed = productInputSchema.safeParse({
      name,
      description,
      sku,
      ...(barcode.trim() === "" ? {} : { barcode }),
      unitOfMeasure: "Each",
      allowFractional: false,
      sellingPrice,
      ...(canViewProfit ? { costPrice } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(taxTreatmentCode ? { taxTreatmentCode } : {}),
      trackingMode,
      ...(trackingMode === "Variant"
        ? {
            variantAttributes: attributes,
            variants: variants.map((variant) => ({
              attributeValues: variant.attributeValues,
              ...(variant.sku ? { sku: variant.sku } : {}),
            })),
          }
        : {}),
    });
    if (!parsed.success) {
      setClientErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setClientErrors([]);
    mutation.mutate(parsed.data);
  }

  const problem = toProblem(mutation.error);

  return (
    <>
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              draft.guard(() => {
                resetForm();
                onClose();
              });
            }}
          >
            {initialProduct ? "Close the edit form" : "Close the product form"}
          </Button>
        </div>
        {clientErrors.length > 0 ? (
          <ProblemSummary
            key={clientErrors.join("|")}
            messages={clientErrors}
            title="Check the highlighted fields"
          />
        ) : null}
        {problem ? <ProblemSummary problem={problem} /> : null}
        {draft.storageWarning ? <p role="status">{draft.storageWarning}</p> : null}
        {draft.status === "restored" ? (
          <p role="status">Draft restored from this browser session.</p>
        ) : null}

        <fieldset className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Identity</legend>
          <TextField
            label="Product name"
            required
            value={name}
            error={fieldError(problem, "name")}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <TextField
            label="SKU"
            required
            value={sku}
            error={fieldError(problem, "sku")}
            onChange={(event) => {
              setSku(event.target.value);
            }}
          />
          <TextField
            label="Barcode"
            value={barcode}
            error={fieldError(problem, "barcode")}
            onChange={(event) => {
              setBarcode(event.target.value);
            }}
          />
          <TextField
            label="Description"
            hint="Optional details that help staff distinguish similar products."
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </fieldset>
        <fieldset className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Pricing and tax</legend>
          <TextField
            label="Selling price"
            required
            inputMode="decimal"
            hint="Tax-inclusive price as configured in InventoryX."
            value={sellingPrice}
            error={fieldError(problem, "sellingPrice")}
            onChange={(event) => {
              setSellingPrice(event.target.value);
            }}
          />
          {canViewProfit ? (
            <TextField
              label="Cost price"
              required
              inputMode="decimal"
              value={costPrice}
              error={fieldError(problem, "costPrice")}
              onChange={(event) => {
                setCostPrice(event.target.value);
              }}
            />
          ) : null}
          <div className="flex flex-col gap-2">
            <SelectField
              label="Category"
              options={categoryOptions}
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
              }}
            />
            {!showCategoryCreator ? (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={() => {
                  setShowCategoryCreator(true);
                }}
              >
                Add category
              </Button>
            ) : (
              <div className="flex flex-col gap-2 rounded-md border p-3">
                <TextField
                  label="New category name"
                  required
                  value={newCategoryName}
                  onChange={(event) => {
                    setNewCategoryName(event.target.value);
                  }}
                />
                {categoryMutations.create.isError ? (
                  <ProblemSummary problem={toProblem(categoryMutations.create.error)} />
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={
                      categoryMutations.create.isPending ||
                      newCategoryName.trim().length < 2
                    }
                    onClick={() => {
                      categoryMutations.create.mutate(
                        { name: newCategoryName.trim(), parentId: null },
                        {
                          onSuccess: (created) => {
                            setCategoryId(created.id);
                            setNewCategoryName("");
                            setShowCategoryCreator(false);
                          },
                        },
                      );
                    }}
                  >
                    Save category
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setShowCategoryCreator(false);
                      setNewCategoryName("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
          <SelectField
            label="Tax treatment"
            options={taxOptions}
            value={taxTreatmentCode}
            onChange={(event) => {
              setTaxTreatmentCode(event.target.value);
            }}
          />
        </fieldset>

        <fieldset className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Stock tracking</legend>
          {initialProduct ? (
            <p className="text-sm text-muted-foreground">
              Tracking mode is fixed after a product is created.
            </p>
          ) : (
            <SelectField
              label="Tracking mode"
              options={TRACKING_MODES.map((mode) => ({ value: mode, label: mode }))}
              value={trackingMode}
              onChange={(event) => {
                setTrackingMode(event.target.value as TrackingMode);
              }}
            />
          )}
        </fieldset>

        {!initialProduct && trackingMode === "Variant" ? (
          <fieldset className="flex flex-col gap-3 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">Variants</legend>
            <TextField
              label="Variant attributes"
              hint="Comma separated, for example: Size, Colour"
              value={attributesRaw}
              onChange={(event) => {
                setAttributesRaw(event.target.value);
              }}
            />
            {variants.map((variant, index) => (
              <div
                // Variant drafts have no server identity until the product is created.
                key={`variant-${String(index)}`}
                role="group"
                aria-label={`Variant ${String(index + 1)}`}
                className="flex flex-col gap-2 rounded-md border p-3"
              >
                {attributes.map((attribute) => (
                  <TextField
                    key={attribute}
                    label={attribute}
                    value={variant.attributeValues[attribute] ?? ""}
                    onChange={(event) => {
                      const value = event.target.value;
                      setVariants((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? {
                                ...item,
                                attributeValues: {
                                  ...item.attributeValues,
                                  [attribute]: value,
                                },
                              }
                            : item,
                        ),
                      );
                    }}
                  />
                ))}
                <TextField
                  label="SKU"
                  value={variant.sku}
                  onChange={(event) => {
                    const value = event.target.value;
                    setVariants((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, sku: value } : item,
                      ),
                    );
                  }}
                />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setVariants((current) => [
                  ...current,
                  { attributeValues: {}, sku: "" },
                ]);
              }}
            >
              Add variant
            </Button>
          </fieldset>
        ) : null}

        <BatchProductFields enabled={!initialProduct && trackingMode === "Batch"} />

        <Button
          type="submit"
          disabled={mutation.isPending}
          aria-busy={mutation.isPending}
        >
          {mutation.isPending
            ? "Saving product…"
            : initialProduct
              ? "Save changes"
              : "Save product"}
        </Button>
      </form>
      {draft.dialog}
    </>
  );
}
