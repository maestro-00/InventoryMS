import { z } from "zod";
import { inventoryxClient } from "../../../../shared/api/client/inventoryx-client";
import { parseResource } from "../../../../shared/api/client/api-result";
import {
  toApiNullish,
  toApiNumber,
  uuidSchema,
} from "../../../../shared/api/client/boundary-schema";
import { quantityStringSchema } from "../../../../shared/money/decimal";

export const stockDirectionSchema = z.enum(["Increase", "Decrease"]);
export const positiveQuantitySchema = quantityStringSchema.refine(
  (value) => Number(value) > 0,
  "Enter a quantity greater than zero.",
);

export const stockIntentInputSchema = z.object({
  locationId: uuidSchema,
  reasonCode: z.string().min(1),
  note: z.string().optional(),
  lines: z
    .array(
      z.object({
        productId: uuidSchema,
        variantId: uuidSchema.optional(),
        quantity: positiveQuantitySchema,
        direction: stockDirectionSchema,
        unitCost: quantityStringSchema.optional(),
      }),
    )
    .min(1),
});
export type StockIntentInput = z.input<typeof stockIntentInputSchema>;

const adjustmentOutcomeSchema = z.object({
  status: z.string(),
  movementProductIds: z.array(uuidSchema).default([]),
  adjustmentId: uuidSchema.nullish(),
});
const stockWriteSchema = z.object({
  result: adjustmentOutcomeSchema,
  stockVersion: z.string().min(1),
});
export type StockIntentOutcome = z.infer<typeof adjustmentOutcomeSchema> & {
  stockVersion: string;
};

const outstandingKeys = new Map<string, string>();
function getOperationKey(scope: string, supplied?: string) {
  if (supplied) return supplied;
  const existing = outstandingKeys.get(scope);
  if (existing) return existing;
  const key = crypto.randomUUID();
  outstandingKeys.set(scope, key);
  return key;
}

export async function fetchStockVersion(
  locationId: string,
  productId: string,
): Promise<string> {
  const outcome = await inventoryxClient.GET("/api/v2/stock/version", {
    params: { query: { locationId, productId } },
  });
  const parsed = parseResource(
    outcome,
    z.object({ version: z.string().min(1) }),
    "Stock version",
  );
  return parsed.etag ?? `"${parsed.value.version}"`;
}

async function writeStockIntent(
  path: "/api/v2/stock/adjustments" | "/api/v2/stock/consumption",
  input: StockIntentInput,
  expectedVersion: string,
  suppliedKey?: string,
): Promise<StockIntentOutcome> {
  const parsed = stockIntentInputSchema.parse(input);
  const scope = `${path}:${expectedVersion}:${JSON.stringify(parsed)}`;
  const key = getOperationKey(scope, suppliedKey);
  const body = {
    locationId: parsed.locationId,
    reasonCode: parsed.reasonCode,
    note: toApiNullish(parsed.note),
    lines: parsed.lines.map((line) => ({
      productId: line.productId,
      variantId: toApiNullish(line.variantId),
      quantity: toApiNumber(line.quantity),
      direction: line.direction,
      unitCost: line.unitCost !== undefined ? toApiNumber(line.unitCost) : null,
    })),
  };
  const outcome =
    path === "/api/v2/stock/adjustments"
      ? await inventoryxClient.POST(path, {
          params: { header: { "If-Match": expectedVersion, "Idempotency-Key": key } },
          body,
        })
      : await inventoryxClient.POST(path, {
          params: { header: { "If-Match": expectedVersion, "Idempotency-Key": key } },
          body,
        });
  const parsedResult = parseResource(outcome, stockWriteSchema, "Stock operation");
  outstandingKeys.delete(scope);
  return {
    ...parsedResult.value.result,
    stockVersion: parsedResult.etag ?? `"${parsedResult.value.stockVersion}"`,
  };
}

export function recordStockIntent(
  input: StockIntentInput,
  expectedVersion: string,
  idempotencyKey?: string,
) {
  return writeStockIntent(
    "/api/v2/stock/adjustments",
    input,
    expectedVersion,
    idempotencyKey,
  );
}

export function recordConsumptionIntent(
  input: StockIntentInput,
  expectedVersion: string,
  idempotencyKey?: string,
) {
  const parsed = stockIntentInputSchema.parse(input);
  if (parsed.lines.some((line) => line.direction !== "Decrease")) {
    throw new Error("Consumption quantities must use Decrease direction.");
  }
  return writeStockIntent(
    "/api/v2/stock/consumption",
    parsed,
    expectedVersion,
    idempotencyKey,
  );
}

const correctionOutcomeSchema = z.object({
  result: z.object({
    id: uuidSchema,
    qtyDelta: z.number(),
    reasonCode: z.string().nullish(),
  }),
  stockVersion: z.string(),
});
export async function correctStockMovement(
  movementId: string,
  input: {
    quantity: string;
    direction: z.infer<typeof stockDirectionSchema>;
    reasonCode: string;
    note?: string;
  },
  expectedVersion: string,
  idempotencyKey: string,
) {
  const outcome = await inventoryxClient.POST("/api/v2/stock/movements/{id}/correct", {
    params: {
      path: { id: movementId },
      header: { "If-Match": expectedVersion, "Idempotency-Key": idempotencyKey },
    },
    body: {
      quantity: toApiNumber(positiveQuantitySchema.parse(input.quantity)),
      direction: input.direction,
      reasonCode: input.reasonCode,
      note: toApiNullish(input.note),
    },
  });
  const parsed = parseResource(
    outcome,
    correctionOutcomeSchema,
    "Stock movement correction",
  );
  return {
    ...parsed.value.result,
    stockVersion: parsed.etag ?? `"${parsed.value.stockVersion}"`,
  };
}
