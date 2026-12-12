import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMutationHandle,
  findMutationHandle,
  listMutationHandles,
  pollOperationStatus,
  replayMutation,
  rememberOperationId,
  sendMutation,
} from "./operation-recovery";
import { parseAppProblem } from "../errors/app-problem";
import { ProblemError } from "../errors/problem-error";

const tenantId = "22222222-2222-4222-8222-222222222222";
const userId = "11111111-1111-4111-8111-111111111111";
const payload = { productId: "product-1", quantity: "2" };

afterEach(() => vi.restoreAllMocks());

describe("safe operation recovery", () => {
  it("finds the original guarded operation by scope, kind, and payload after remount", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const original = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "purchasing.receipt.v2",
      payload,
      storage,
    });
    expect(
      await findMutationHandle({
        tenantId,
        userId,
        operationKind: "purchasing.receipt.v2",
        payload,
        storage,
      }),
    ).toEqual(original);
    expect(
      await findMutationHandle({
        tenantId,
        userId,
        operationKind: "purchasing.close-short.v2",
        payload,
        storage,
      }),
    ).toBeNull();
    expect(
      await findMutationHandle({
        tenantId,
        userId,
        operationKind: "purchasing.receipt.v2",
        payload: { ...payload, quantity: "5" },
        storage,
      }),
    ).toBeNull();
  });

  it("persists only scoped operation identity before sending, never request secrets or review proof", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const handle = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "stock.adjustment",
      payload,
      storage,
    });
    const persisted = JSON.stringify(storage);

    expect(handle).toMatchObject({
      tenantId,
      userId,
      operationKind: "stock.adjustment",
    });
    expect(handle.idempotencyKey).toBeTruthy();
    expect(handle.payloadDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(persisted).toContain(handle.idempotencyKey);
    expect(persisted).not.toContain("product-1");
    expect(persisted).not.toContain("quantity");
    expect(persisted).not.toContain("accessToken");
    expect(persisted).not.toContain("review");
    expect(persisted).not.toContain("grant");
  });

  it("keeps unresolved handles scoped to their original tenant and actor", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const original = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "sale.commit",
      payload,
      storage,
    });
    expect(listMutationHandles({ tenantId, userId, storage })).toEqual([original]);
    expect(
      listMutationHandles({
        tenantId: "44444444-4444-4444-8444-444444444444",
        userId,
        storage,
      }),
    ).toEqual([]);
    expect(
      listMutationHandles({
        tenantId,
        userId: "55555555-5555-4555-8555-555555555555",
        storage,
      }),
    ).toEqual([]);
  });

  it("replays only the same payload with its original idempotency key", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const handle = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "stock.adjustment",
      payload,
      storage,
    });
    const send = vi.fn((_body: unknown, identity: { idempotencyKey: string }) => {
      expect(listMutationHandles({ tenantId, userId, storage })).toContainEqual(
        expect.objectContaining({
          idempotencyKey: identity.idempotencyKey,
        }),
      );
      return Promise.resolve(identity);
    });

    await sendMutation(handle, payload, send, { tenantId, userId, storage });
    await replayMutation(handle, payload, send, { tenantId, userId, storage });
    expect(send).toHaveBeenCalledWith(payload, {
      idempotencyKey: handle.idempotencyKey,
    });
    await expect(
      replayMutation(handle, { ...payload, quantity: "3" }, send, {
        tenantId,
        userId,
        storage,
      }),
    ).rejects.toThrow(/payload changed/i);
    await expect(
      replayMutation(handle, payload, send, {
        tenantId: "44444444-4444-4444-8444-444444444444",
        userId,
        storage,
      }),
    ).rejects.toThrow(/different tenant or user/i);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("stores a known operation ID and waits at least the server poll delay before checking it", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const handle = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "stock.adjustment",
      payload,
      storage,
    });
    const operationId = "66666666-6666-4666-8666-666666666666";
    rememberOperationId(handle, operationId, storage);
    const delays: number[] = [];
    const fetcher = vi.fn((url: string) => {
      expect(url).toBe(`/api/v2/operations/${operationId}`);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            operationId,
            operationKind: "stock.adjustment",
            state: "Completed",
            safeErrorCode: null,
            resultReferenceType: "stock-adjustment",
            resultReferenceId: "adjustment-7",
            resultStatusCode: 200,
            pollAfterSeconds: 1,
            updatedAt: "2026-12-03T12:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    const status = await pollOperationStatus(handle, {
      scope: { tenantId, userId },
      storage,
      fetcher,
      pollAfterMs: 750,
      wait: (milliseconds) => {
        delays.push(milliseconds);
        return Promise.resolve();
      },
    });

    expect(delays).toEqual([750]);
    expect(status.state).toBe("Completed");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(listMutationHandles({ tenantId, userId, storage })).toEqual([]);
  });

  it("looks up an operation by its scoped kind and key when no ID is known", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const handle = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "sale.commit",
      payload,
      storage,
    });
    let requestedUrl = "";
    let requestedInit: RequestInit | undefined;
    const fetcher = (url: string, init?: RequestInit) => {
      requestedUrl = url;
      requestedInit = init;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            operationId: "66666666-6666-4666-8666-666666666666",
            operationKind: "sale.commit",
            state: "InProgress",
            safeErrorCode: null,
            resultReferenceType: null,
            resultReferenceId: null,
            resultStatusCode: null,
            pollAfterSeconds: 1,
            updatedAt: "2026-12-03T12:00:00Z",
          }),
          { status: 200 },
        ),
      );
    };

    const status = await pollOperationStatus(handle, {
      scope: { tenantId, userId },
      storage,
      fetcher,
    });

    expect(requestedUrl).toBe("/api/v2/operations/by-key?operationKind=sale.commit");
    expect(new Headers(requestedInit?.headers).get("Idempotency-Key")).toBe(
      handle.idempotencyKey,
    );
    expect(status.state).toBe("InProgress");
    expect(listMutationHandles({ tenantId, userId, storage })).toEqual([
      expect.objectContaining({ operationId: status.operationId }),
    ]);
  });

  it("retains a 202 operation reference and waits for its server delay on the next poll", async () => {
    const storage = window.sessionStorage;
    storage.clear();
    const handle = await createMutationHandle({
      tenantId,
      userId,
      operationKind: "stock.adjustment",
      payload,
      storage,
    });
    const operationId = "66666666-6666-4666-8666-666666666666";
    const pending = new ProblemError(
      parseAppProblem({
        status: 202,
        body: { operationId, pollAfterSeconds: 2, title: "Still reconciling" },
        headers: new Headers({ Location: `/api/v2/operations/${operationId}` }),
      }),
    );
    await expect(
      sendMutation(handle, payload, () => Promise.reject(pending), {
        tenantId,
        userId,
        storage,
      }),
    ).rejects.toBe(pending);
    expect(listMutationHandles({ tenantId, userId, storage })).toEqual([
      expect.objectContaining({ operationId, pollAfterSeconds: 2 }),
    ]);

    const delays: number[] = [];
    await pollOperationStatus(handle, {
      scope: { tenantId, userId },
      storage,
      fetcher: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              operationId,
              operationKind: "stock.adjustment",
              state: "InProgress",
              safeErrorCode: null,
              resultReferenceType: null,
              resultReferenceId: null,
              resultStatusCode: null,
              pollAfterSeconds: 3,
              updatedAt: "2026-12-03T12:00:00Z",
            }),
            { status: 200 },
          ),
        ),
      wait: (milliseconds) => {
        delays.push(milliseconds);
        return Promise.resolve();
      },
    });
    expect(delays).toEqual([2000]);
    expect(listMutationHandles({ tenantId, userId, storage })).toEqual([
      expect.objectContaining({ operationId, pollAfterSeconds: 3 }),
    ]);
  });
});
