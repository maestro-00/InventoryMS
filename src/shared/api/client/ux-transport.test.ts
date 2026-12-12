import { afterEach, describe, expect, it, vi } from "vitest";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("versioned InventoryX transport contract", () => {
  it("uses the configured origin for both generated v1 and direct v2 requests", async () => {
    vi.stubEnv("VITE_INVENTORYX_ORIGIN", "https://inventoryx.test/");
    const urls: string[] = [];
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      urls.push(request.url);
      const body = request.url.includes("/api/v2/")
        ? []
        : { items: [], page: 1, pageSize: 50, totalCount: 0 };
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    const { inventoryxClient } = await import("./inventoryx-client");
    const { fetchPaymentMethods } =
      await import("../../../features/billing/api/billing-queries");
    await inventoryxClient.GET("/api/v1/products");
    await fetchPaymentMethods();

    expect(urls).toEqual([
      "https://inventoryx.test/api/v1/products",
      "https://inventoryx.test/api/v2/billing/payment-methods",
    ]);
  });

  it("propagates cancellation to an in-flight request and does not retry it", async () => {
    const { authorizedFetch } = await import("./authorized-fetch");
    const controller = new AbortController();
    let calls = 0;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            reject(new DOMException("Request aborted", "AbortError"));
          },
          { once: true },
        );
      });
    });

    const pending = authorizedFetch("https://inventoryx.test/api/v1/products", {
      signal: controller.signal,
    });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBe(1);
  });

  it("preserves Idempotency-Key and If-Match exactly across one auth refresh retry", async () => {
    const { sessionManager } = await import("../../auth/session-manager");
    const { authorizedFetch } = await import("./authorized-fetch");
    sessionManager.setSession({
      userId: "11111111-1111-4111-8111-111111111111",
      tenantId: "22222222-2222-4222-8222-222222222222",
      role: "Owner",
      permissions: ["ManageStock"],
      locationScope: ["33333333-3333-4333-8333-333333333333"],
      expiresAt: "2027-01-01T00:00:00.000Z",
      accessToken: "first-access",
      refreshToken: "first-refresh",
    });
    const writes: Headers[] = [];
    let writeCalls = 0;
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.url.includes("/auth/refresh")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              accessToken: "second-access",
              refreshToken: "second-refresh",
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
        );
      }
      writeCalls += 1;
      writes.push(new Headers(request.headers));
      return Promise.resolve(
        new Response(null, { status: writeCalls === 1 ? 401 : 200 }),
      );
    });

    const response = await authorizedFetch(
      "https://inventoryx.test/api/v2/stock/adjustments",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "op-key-1",
          "If-Match": '"stock-v7"',
        },
        body: JSON.stringify({
          productId: "product-1",
          quantity: "2",
          direction: "decrease",
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(writes).toHaveLength(2);
    for (const headers of writes) {
      expect(headers.get("Idempotency-Key")).toBe("op-key-1");
      expect(headers.get("If-Match")).toBe('"stock-v7"');
    }
  });

  it("maps safe problem codes while dropping unrecognized provider extensions", async () => {
    const { readProblem } = await import("./inventoryx-client");
    const problem = await readProblem(
      new Response(
        JSON.stringify({
          title: "Record changed",
          status: 412,
          detail: "Reload and review the current stock.",
          traceId: "trace-safe",
          code: "record_changed",
          authorizationUrl: "https://provider.test/secret",
          providerToken: "must-not-escape",
        }),
        { status: 412, headers: { "Content-Type": "application/problem+json" } },
      ),
      "PUT",
    );

    expect(problem).toMatchObject({
      kind: "stale",
      status: 412,
      traceId: "trace-safe",
    });
    expect(problem.extensions).toEqual({ code: "record_changed" });
    expect(JSON.stringify(problem)).not.toContain("provider.test");
    expect(JSON.stringify(problem)).not.toContain("must-not-escape");
  });

  it("marks an interrupted write as uncertain and does not retry it", async () => {
    const { authorizedFetch, UncertainOutcomeError } =
      await import("./authorized-fetch");
    let calls = 0;
    globalThis.fetch = vi.fn(() => {
      calls += 1;
      return Promise.reject(new TypeError("connection lost"));
    });

    await expect(
      authorizedFetch("/api/v2/stock/adjustments", {
        method: "POST",
        headers: { "Idempotency-Key": "op-key-uncertain" },
        body: JSON.stringify({ quantity: "2" }),
      }),
    ).rejects.toBeInstanceOf(UncertainOutcomeError);
    expect(calls).toBe(1);
  });

  it("classifies a server error after a write as an uncertain outcome", async () => {
    const { readProblem } = await import("./inventoryx-client");
    const problem = await readProblem(
      new Response(JSON.stringify({ title: "Temporary failure" }), { status: 503 }),
      "POST",
    );

    expect(problem.kind).toBe("uncertain");
  });
});
