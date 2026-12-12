import { z } from "zod";

export const purchasingSearchSchema = z.object({
  tab: z.enum(["suppliers", "orders", "receive", "costs"]).optional(),
  status: z.string().optional(),
  supplierId: z.string().optional(),
});

export type PurchasingSearch = z.infer<typeof purchasingSearchSchema>;
