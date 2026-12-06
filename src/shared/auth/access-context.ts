import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { z } from "zod";
import { inventoryxClient } from "../api/client/inventoryx-client";
import { parseValue } from "../api/client/api-result";
import { permissionSchema, type SessionSnapshot } from "./access-policy";
import { scopedQueryKey, permissionRevisionFor } from "../api/client/query-scope";
import { uuidSchema } from "../api/client/boundary-schema";
import { useSession } from "./session-context";

export const accessContextSchema = z
  .object({
    userId: z.string().min(1),
    tenantId: uuidSchema,
    role: z.string().min(1),
    permissions: z.array(permissionSchema),
    allowedLocationIds: z.array(uuidSchema),
    permissionRevision: z.string().min(1),
    entitlementRevision: z.string().min(1),
    effectiveFeatures: z.record(z.string(), z.boolean()),
    requiredPlanLabels: z.record(z.string(), z.string()),
    accessMode: z.enum(["normal", "grace", "readOnly", "unavailable"]),
    operationalDeadlineUtc: z.iso.datetime({ offset: true }).nullable(),
  })
  .strict();

export type AccessContext = z.infer<typeof accessContextSchema>;

export function accessContextQueryKey(
  session:
    Pick<SessionSnapshot, "tenantId" | "role" | "permissions"> | null | undefined,
): readonly unknown[] {
  return scopedQueryKey({
    tenantId: session?.tenantId ?? "anonymous",
    permissionRevision: permissionRevisionFor(session),
    resource: "access-context",
  });
}

export async function fetchAccessContext(): Promise<AccessContext> {
  const outcome = await inventoryxClient.GET("/api/v1/tenant/access-context");
  return parseValue(outcome, accessContextSchema, "Access context");
}

/** Staff-safe access bootstrap; errors stay unavailable and never grant access by default. */
export function useAccessContext(): UseQueryResult<AccessContext> {
  const { session } = useSession();
  const queryKey = accessContextQueryKey(session);
  return useQuery({
    queryKey,
    queryFn: fetchAccessContext,
    enabled: session !== null,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}
