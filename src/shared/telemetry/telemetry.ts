type TelemetryPayload = Record<string, string | number | boolean | undefined>;

export type UxJourney =
  | "billing"
  | "pos"
  | "inventory"
  | "purchasing"
  | "offline"
  | "reports"
  | "setup"
  | "staff"
  | "shared";
export type UxStep =
  | "navigation"
  | "list"
  | "review"
  | "submit"
  | "save"
  | "restore"
  | "duplicate"
  | "conflict"
  | "error"
  | "complete"
  | "recover";
export type UxOutcome =
  "success" | "failure" | "duplicate" | "conflict" | "restored" | "discarded";

const SAFE_ROUTE_SEGMENTS = new Set([
  "dashboard",
  "inventory",
  "counts",
  "transfers",
  "products",
  "categories",
  "locations",
  "stock",
  "purchasing",
  "orders",
  "receiving",
  "suppliers",
  "invoices",
  "billing",
  "plans",
  "methods",
  "reports",
  "exports",
  "schedules",
  "settings",
  "business",
  "receipts",
  "security",
  "staff",
  "sales",
  "pos",
  "tills",
  "shifts",
  "offline",
  "review",
  "notifications",
  "onboarding",
  "setup",
  "adjustments",
  "movements",
  "batches",
  "alerts",
  "reorder",
  "favourites",
  "returns",
  "login",
  "register",
  "invite",
  "accept",
  "auth",
  "google-callback",
]);

const SENSITIVE = /token|password|pin|authorization|email|receipt|sale|amount|refresh/i;
const SAFE_PAYLOAD_KEYS = new Set([
  "traceId",
  "routeId",
  "routeTemplate",
  "name",
  "message",
  "durationMs",
  "pendingCount",
  "usageRatio",
  "state",
  "value",
  "journey",
  "step",
  "outcome",
]);
const UX_JOURNEYS: readonly UxJourney[] = [
  "billing",
  "pos",
  "inventory",
  "purchasing",
  "offline",
  "reports",
  "setup",
  "staff",
  "shared",
];
const UX_STEPS: readonly UxStep[] = [
  "navigation",
  "list",
  "review",
  "submit",
  "save",
  "restore",
  "duplicate",
  "conflict",
  "error",
  "complete",
  "recover",
];
const UX_OUTCOMES: readonly UxOutcome[] = [
  "success",
  "failure",
  "duplicate",
  "conflict",
  "restored",
  "discarded",
];

export function scrubTelemetryPayload(payload: TelemetryPayload): TelemetryPayload {
  const next: TelemetryPayload = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!SAFE_PAYLOAD_KEYS.has(key)) continue;
    if (SENSITIVE.test(key)) continue;
    if (key === "routeId" || key === "routeTemplate") {
      if (typeof value === "string") next[key] = sanitizeRouteTemplate(value);
      continue;
    }
    if (typeof value === "string" && SENSITIVE.test(value)) continue;
    if (key === "journey" && !UX_JOURNEYS.includes(value as UxJourney)) continue;
    if (key === "step" && !UX_STEPS.includes(value as UxStep)) continue;
    if (key === "outcome" && !UX_OUTCOMES.includes(value as UxOutcome)) continue;
    if (
      key === "durationMs" &&
      (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    )
      continue;
    next[key] = value;
  }
  return next;
}

/** Keep only stable route categories; unknown segments may contain record or identity data. */
export function sanitizeRouteTemplate(route: string): string {
  const pathname = route.split(/[?#]/, 1)[0] ?? "";
  const segments = pathname.split("/").filter(Boolean).slice(0, 8);
  return `/${segments
    .map((segment) => {
      const normalized = segment.toLowerCase();
      return SAFE_ROUTE_SEGMENTS.has(normalized) ? normalized : ":id";
    })
    .join("/")}`;
}

export function captureUxMetric(input: {
  routeTemplate: string;
  journey: UxJourney;
  step: UxStep;
  outcome: UxOutcome;
  durationMs?: number;
}): void {
  if (import.meta.env.VITE_TELEMETRY_ENABLED !== "true") return;
  if (
    !UX_JOURNEYS.includes(input.journey) ||
    !UX_STEPS.includes(input.step) ||
    !UX_OUTCOMES.includes(input.outcome)
  )
    return;
  const durationMs = input.durationMs;
  const payload: TelemetryPayload = {
    routeTemplate: sanitizeRouteTemplate(input.routeTemplate),
    journey: input.journey,
    step: input.step,
    outcome: input.outcome,
    ...(typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0
      ? { durationMs: Math.min(Math.round(durationMs), 3_600_000) }
      : {}),
  };
  console.info("telemetry:ux", payload);
}

export function captureError(error: Error, context: TelemetryPayload = {}): void {
  const payload = scrubTelemetryPayload({
    name: error.name,
    ...context,
  });
  if (import.meta.env.VITE_TELEMETRY_ENABLED === "true") {
    console.info("telemetry:error", payload);
  }
}

export function captureWebVital(name: string, value: number): void {
  if (import.meta.env.VITE_TELEMETRY_ENABLED === "true") {
    console.info("telemetry:vital", { name, value });
  }
}

export function captureRouteTiming(routeId: string, durationMs: number): void {
  if (import.meta.env.VITE_TELEMETRY_ENABLED === "true") {
    console.info("telemetry:route", {
      routeId: sanitizeRouteTemplate(routeId),
      ...(Number.isFinite(durationMs) && durationMs >= 0
        ? { durationMs: Math.min(Math.round(durationMs), 3_600_000) }
        : {}),
    });
  }
}

export function captureSyncState(state: string, pendingCount: number): void {
  if (import.meta.env.VITE_TELEMETRY_ENABLED === "true") {
    console.info("telemetry:sync", { state, pendingCount });
  }
}

export function captureStoragePressure(usageRatio: number): void {
  if (import.meta.env.VITE_TELEMETRY_ENABLED === "true") {
    console.info("telemetry:storage", { usageRatio });
  }
}
