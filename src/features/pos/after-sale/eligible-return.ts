import Decimal from "decimal.js";
import { apiQuantitySchema } from "../../../shared/api/client/boundary-schema";

export function eligibleReturnQty(line: {
  qty: string | number;
  qtyReturned?: string | number;
  qtyReturnable?: string | number | undefined;
}): string {
  if (line.qtyReturnable !== undefined) {
    const authoritative = apiQuantitySchema.parse(line.qtyReturnable);
    const amount = new Decimal(authoritative);
    return amount.isInteger() ? amount.toFixed(0) : amount.toFixed(3);
  }
  const remaining = new Decimal(apiQuantitySchema.parse(line.qty)).minus(
    apiQuantitySchema.parse(line.qtyReturned ?? "0"),
  );
  return remaining.isInteger() ? remaining.toFixed(0) : remaining.toFixed(3);
}
