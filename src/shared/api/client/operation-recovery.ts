import { z } from "zod";
import { authorizedFetch } from "./authorized-fetch";
import { isProblemError } from "../errors/problem-error";

const STATUS_STATES = [
  "InProgress",
  "Completed",
  "FailedNoEffect",
  "Unresolved",
] as const;
const operationStatusSchema = z.object({
  operationId: z.uuid(),
  operationKind: z.string(),
  state: z.enum(STATUS_STATES),
  safeErrorCode: z.string().nullable(),
  resultReferenceType: z.string().nullable(),
  resultReferenceId: z.string().nullable(),
  resultStatusCode: z.number().int().nullable(),
  pollAfterSeconds: z.number().int().nonnegative(),
  updatedAt: z.string(),
});

export type OperationStatus = z.infer<typeof operationStatusSchema>;

export interface MutationHandle {
  tenantId: string;
  userId: string;
  operationKind: string;
  idempotencyKey: string;
  payloadDigest: string;
  operationId?: string;
  pollAfterSeconds?: number;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Scope = Pick<MutationHandle, "tenantId" | "userId">;

interface CreateMutationHandleInput extends Scope {
  operationKind: string;
  payload: unknown;
  storage?: StorageLike;
}

interface PollOptions {
  scope: Scope;
  storage?: StorageLike;
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>;
  pollAfterMs?: number;
  wait?: (milliseconds: number) => Promise<void>;
}

function getStorage(storage?: StorageLike): StorageLike {
  if (storage) return storage;
  if (typeof window === "undefined")
    throw new Error("Operation recovery requires session storage.");
  return window.sessionStorage;
}

function storageKey(scope: Scope): string {
  return `inventoryx.operation-recovery.v1:${encodeURIComponent(scope.tenantId)}:${encodeURIComponent(scope.userId)}`;
}

function isMutationHandle(value: unknown): value is MutationHandle {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<MutationHandle>;
  return (
    typeof candidate.tenantId === "string" &&
    typeof candidate.userId === "string" &&
    typeof candidate.operationKind === "string" &&
    typeof candidate.idempotencyKey === "string" &&
    typeof candidate.payloadDigest === "string" &&
    (candidate.operationId === undefined ||
      typeof candidate.operationId === "string") &&
    (candidate.pollAfterSeconds === undefined ||
      (Number.isInteger(candidate.pollAfterSeconds) && candidate.pollAfterSeconds >= 0))
  );
}

function readHandles(storage: StorageLike, scope: Scope): MutationHandle[] {
  const raw = storage.getItem(storageKey(scope));
  if (!raw) return [];
  try {
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values)) return [];
    return values
      .filter(isMutationHandle)
      .filter(
        (handle) =>
          handle.tenantId === scope.tenantId && handle.userId === scope.userId,
      );
  } catch {
    return [];
  }
}

function writeHandles(
  storage: StorageLike,
  scope: Scope,
  handles: MutationHandle[],
): void {
  const safeHandles = handles.map((handle) => ({
    tenantId: handle.tenantId,
    userId: handle.userId,
    operationKind: handle.operationKind,
    idempotencyKey: handle.idempotencyKey,
    payloadDigest: handle.payloadDigest,
    ...(handle.operationId ? { operationId: handle.operationId } : {}),
    ...(handle.pollAfterSeconds !== undefined
      ? { pollAfterSeconds: handle.pollAfterSeconds }
      : {}),
  }));
  storage.setItem(storageKey(scope), JSON.stringify(safeHandles));
}

function canonicalize(value: unknown): string {
  if (value === undefined)
    throw new Error("Mutation payload must be JSON serializable.");
  if (Array.isArray(value))
    return `[${value.map((item) => (item === undefined ? "null" : canonicalize(item))).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function digestPayload(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalize(payload));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function createMutationHandle(
  input: CreateMutationHandleInput,
): Promise<MutationHandle> {
  const storage = getStorage(input.storage);
  const handle: MutationHandle = {
    tenantId: input.tenantId,
    userId: input.userId,
    operationKind: input.operationKind,
    idempotencyKey: globalThis.crypto.randomUUID(),
    payloadDigest: await digestPayload(input.payload),
  };
  const handles = readHandles(storage, handle);
  handles.push(handle);
  // Persist the allowlisted identity before the caller is allowed to send the mutation.
  writeHandles(storage, handle, handles);
  return handle;
}

export function listMutationHandles(
  input: Scope & { storage?: StorageLike },
): MutationHandle[] {
  return readHandles(getStorage(input.storage), input);
}

/** Finds an existing safe operation identity after reload without persisting its request body. */
export async function findMutationHandle(
  input: CreateMutationHandleInput,
): Promise<MutationHandle | null> {
  const digest = await digestPayload(input.payload);
  const match = listMutationHandles(input)
    .filter(
      (handle) =>
        handle.operationKind === input.operationKind && handle.payloadDigest === digest,
    )
    .at(-1);
  return match ?? null;
}

export function clearMutationHandle(
  handle: MutationHandle,
  storageInput?: StorageLike,
): void {
  const storage = getStorage(storageInput);
  const handles = readHandles(storage, handle).filter(
    (item) => item.idempotencyKey !== handle.idempotencyKey,
  );
  if (handles.length === 0) {
    try {
      storage.removeItem(storageKey(handle));
    } catch {
      // In-memory recovery is already gone with the page; storage cleanup is best effort.
    }
    return;
  }
  writeHandles(storage, handle, handles);
}

export function clearMutationHandlesForIdentity(
  scope: Scope,
  storageInput?: StorageLike,
): void {
  const storage = getStorage(storageInput);
  try {
    storage.removeItem(storageKey(scope));
  } catch {
    // Identity teardown must continue even when browser storage is denied.
  }
}

export function rememberOperationId(
  handle: MutationHandle,
  operationId: string,
  storageInput?: StorageLike,
): MutationHandle {
  const parsedId = z.uuid().parse(operationId);
  const storage = getStorage(storageInput);
  const handles = readHandles(storage, handle);
  const index = handles.findIndex(
    (item) => item.idempotencyKey === handle.idempotencyKey,
  );
  if (index < 0)
    throw new Error(
      "This operation identity is no longer available in its original session scope.",
    );
  const existing = handles[index];
  if (!existing)
    throw new Error(
      "This operation identity is no longer available in its original session scope.",
    );
  const updated = { ...existing, operationId: parsedId };
  handles[index] = updated;
  writeHandles(storage, handle, handles);
  return updated;
}

function rememberPollAfterSeconds(
  handle: MutationHandle,
  seconds: number,
  storageInput?: StorageLike,
): void {
  const safeSeconds = Math.min(30, Math.max(0, Math.floor(seconds)));
  const storage = getStorage(storageInput);
  const handles = readHandles(storage, handle);
  const index = handles.findIndex(
    (item) => item.idempotencyKey === handle.idempotencyKey,
  );
  if (index < 0 || !handles[index]) return;
  handles[index] = { ...handles[index], pollAfterSeconds: safeSeconds };
  writeHandles(storage, handle, handles);
}

function resolveHandle(
  handle: MutationHandle,
  storageInput?: StorageLike,
  scope: Scope = handle,
): MutationHandle {
  if (handle.tenantId !== scope.tenantId || handle.userId !== scope.userId) {
    throw new Error("This operation belongs to a different tenant or user.");
  }
  const stored = readHandles(getStorage(storageInput), scope).find(
    (candidate) => candidate.idempotencyKey === handle.idempotencyKey,
  );
  if (!stored)
    throw new Error(
      "This operation identity is no longer available in its original session scope.",
    );
  return stored;
}

export async function replayMutation<TPayload, TResult>(
  handle: MutationHandle,
  payload: TPayload,
  send: (payload: TPayload, identity: { idempotencyKey: string }) => Promise<TResult>,
  scope: Scope & { storage?: StorageLike },
): Promise<TResult> {
  const stored = resolveHandle(handle, scope.storage, scope);
  const digest = await digestPayload(payload);
  if (digest !== stored.payloadDigest) {
    throw new Error(
      "The mutation payload changed. Review the existing operation before creating a new one.",
    );
  }
  // The operation key is reused; callers must not create a new handle for an uncertain retry.
  try {
    return await send(payload, { idempotencyKey: stored.idempotencyKey });
  } catch (error) {
    if (isProblemError(error) && error.problem.kind === "operationPending") {
      const operationId = error.problem.extensions.operationId;
      const pollAfterSeconds = error.problem.extensions.pollAfterSeconds;
      if (typeof operationId === "string")
        rememberOperationId(handle, operationId, scope.storage);
      if (typeof pollAfterSeconds === "number")
        rememberPollAfterSeconds(handle, pollAfterSeconds, scope.storage);
    }
    throw error;
  }
}

export function sendMutation<TPayload, TResult>(
  handle: MutationHandle,
  payload: TPayload,
  send: (payload: TPayload, identity: { idempotencyKey: string }) => Promise<TResult>,
  scope: Scope & { storage?: StorageLike },
): Promise<TResult> {
  // Initial sends use the same scoped, digest-checked identity as an uncertain replay.
  return replayMutation(handle, payload, send, scope);
}

async function readOperationStatus(
  url: string,
  fetcher: (url: string, init?: RequestInit) => Promise<Response>,
  init?: RequestInit,
): Promise<OperationStatus> {
  const response = await fetcher(url, init);
  if (!response.ok)
    throw new Error(
      `Could not inspect operation status (HTTP ${String(response.status)}).`,
    );
  const status = operationStatusSchema.parse(await response.json());
  return status;
}

export async function pollOperationStatus(
  handle: MutationHandle,
  options: PollOptions,
): Promise<OperationStatus> {
  const stored = resolveHandle(handle, options.storage, options.scope);
  const wait =
    options.wait ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  const delay = Math.max(
    0,
    options.pollAfterMs ?? (stored.pollAfterSeconds ?? 0) * 1000,
  );
  if (delay > 0) await wait(delay);
  const fetcher =
    options.fetcher ??
    ((url: string, init?: RequestInit) => authorizedFetch(url, init));
  let status: OperationStatus;
  if (stored.operationId) {
    status = await readOperationStatus(
      `/api/v2/operations/${encodeURIComponent(stored.operationId)}`,
      fetcher,
    );
  } else {
    const query = new URLSearchParams({ operationKind: stored.operationKind });
    status = await readOperationStatus(
      `/api/v2/operations/by-key?${query.toString()}`,
      fetcher,
      {
        headers: { "Idempotency-Key": stored.idempotencyKey },
      },
    );
    rememberOperationId(handle, status.operationId, options.storage);
  }
  rememberPollAfterSeconds(handle, status.pollAfterSeconds, options.storage);
  if (status.state === "Completed" || status.state === "FailedNoEffect") {
    clearMutationHandle(handle, options.storage);
  }
  return status;
}
