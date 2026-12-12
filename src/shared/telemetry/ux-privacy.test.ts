import { describe, expect, it, vi } from "vitest";
import {
  captureError,
  captureUxMetric,
  sanitizeRouteTemplate,
  scrubTelemetryPayload,
} from "./telemetry";

/**
 * Telemetry privacy allowlist / redaction (T218).
 * Allowed keys are operational only: route ids, metric names, counts, ratios, trace ids.
 * Financial amounts, tokens, emails, receipt bodies, and authorization material must drop.
 */

const ALLOWED_KEYS = new Set([
  "traceId",
  "routeId",
  "name",
  "message",
  "durationMs",
  "pendingCount",
  "usageRatio",
  "state",
  "value",
]);

describe("telemetry privacy allowlist", () => {
  it("redacts sensitive keys and values even when mixed into an event", () => {
    const scrubbed = scrubTelemetryPayload({
      traceId: "trace-privacy-1",
      routeId: "/pos",
      token: "eyJhbGciOiJIUzI1NiJ9",
      refreshToken: "rotating",
      password: "hunter2",
      pin: "1234",
      authorization: "Bearer secret",
      email: "owner@example.com",
      receipt: "Sugar 1kg x2 total 20.00",
      sale: "sale-uuid",
      amount: "20.00",
      note: "contains refresh token leak",
    });

    expect(Object.keys(scrubbed).sort()).toEqual(["routeId", "traceId"]);
    for (const key of Object.keys(scrubbed)) {
      expect(ALLOWED_KEYS.has(key)).toBe(true);
    }
  });

  it("never logs scrubbed secrets when telemetry is enabled", () => {
    vi.stubEnv("VITE_TELEMETRY_ENABLED", "true");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    captureError(new Error("sync failed"), {
      token: "secret-access",
      amount: "9.99",
      email: "cashier@shop.gh",
      traceId: "trace-privacy-2",
    });
    expect(info).toHaveBeenCalled();
    const payload = info.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.traceId).toBe("trace-privacy-2");
    expect(payload.token).toBeUndefined();
    expect(payload.amount).toBeUndefined();
    expect(payload.email).toBeUndefined();
    info.mockRestore();
    vi.unstubAllEnvs();
  });

  it("records only scrubbed route-template journey metrics and excludes identity or form values", () => {
    vi.stubEnv("VITE_TELEMETRY_ENABLED", "true");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const event = {
      routeTemplate: "/inventory/counts/owner@example.com?tenantId=secret",
      journey: "inventory",
      step: "restore",
      outcome: "restored",
      durationMs: 12.8,
      email: "owner@example.com",
      formValue: "private-note",
      tenantId: "tenant-secret",
    } as const;
    captureUxMetric(event);
    expect(info).toHaveBeenCalledWith("telemetry:ux", {
      routeTemplate: "/inventory/counts/:id",
      journey: "inventory",
      step: "restore",
      outcome: "restored",
      durationMs: 13,
    });
    expect(
      sanitizeRouteTemplate("/customers/kwame-nkrumah/sales/123?email=secret"),
    ).toBe("/:id/:id/sales/:id");
    info.mockRestore();
    vi.unstubAllEnvs();
  });

  it("captures duplicate, conflict, and recovery outcomes with bounded duration values", () => {
    vi.stubEnv("VITE_TELEMETRY_ENABLED", "true");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    for (const outcome of ["duplicate", "conflict", "discarded"] as const) {
      captureUxMetric({
        routeTemplate: "/offline/review",
        journey: "offline",
        step: "recover",
        outcome,
        durationMs: 9_999_999,
      });
    }
    expect(info.mock.calls.map((call): unknown => call[1])).toEqual([
      {
        routeTemplate: "/offline/review",
        journey: "offline",
        step: "recover",
        outcome: "duplicate",
        durationMs: 3_600_000,
      },
      {
        routeTemplate: "/offline/review",
        journey: "offline",
        step: "recover",
        outcome: "conflict",
        durationMs: 3_600_000,
      },
      {
        routeTemplate: "/offline/review",
        journey: "offline",
        step: "recover",
        outcome: "discarded",
        durationMs: 3_600_000,
      },
    ]);
    info.mockRestore();
    vi.unstubAllEnvs();
  });
});
