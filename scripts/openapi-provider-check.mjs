#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const METHODS = new Set([
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
]);

function operationMap(document) {
  if (
    !document ||
    typeof document !== "object" ||
    !document.paths ||
    typeof document.paths !== "object"
  ) {
    throw new Error("OpenAPI document has no paths object.");
  }
  const operations = new Map();
  for (const [route, item] of Object.entries(document.paths)) {
    if (!item || typeof item !== "object") continue;
    for (const [method, operation] of Object.entries(item)) {
      if (
        !METHODS.has(method.toLowerCase()) ||
        !operation ||
        typeof operation !== "object"
      )
        continue;
      operations.set(`${method.toLowerCase()} ${route}`, operation);
    }
  }
  return operations;
}

export function compareOpenApiDocuments(
  snapshot,
  provider,
  version,
  intentionalDifferences = [],
) {
  const expected = operationMap(snapshot);
  const actual = operationMap(provider);
  const differences = [];
  for (const key of new Set([...expected.keys(), ...actual.keys()])) {
    const direction = !actual.has(key)
      ? "snapshot-only"
      : !expected.has(key)
        ? "provider-only"
        : null;
    if (direction) differences.push({ version, direction, operation: key });
  }
  const accepted = new Map(
    intentionalDifferences
      .filter((item) => item.version === version)
      .map((item) => [`${item.direction} ${item.operation}`, item.reason]),
  );
  const unexpected = differences.filter(
    (item) => !accepted.has(`${item.direction} ${item.operation}`),
  );
  const staleExceptions = [...accepted.keys()].filter(
    (key) => !differences.some((item) => `${item.direction} ${item.operation}` === key),
  );
  return {
    expectedCount: expected.size,
    actualCount: actual.size,
    differences,
    unexpected,
    staleExceptions,
  };
}

function runGeneratedClientCheck() {
  const result = spawnSync("pnpm", ["api:check"], { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0)
    throw new Error("Generated clients do not match the checked-in v1/v2 snapshots.");
}

async function main() {
  const origin = (
    process.env.INVENTORYX_PROVIDER_ORIGIN ??
    process.env.VITE_INVENTORYX_ORIGIN ??
    ""
  )
    .trim()
    .replace(/\/$/, "");
  if (!origin)
    throw new Error(
      "Set INVENTORYX_PROVIDER_ORIGIN to the running InventoryX provider origin.",
    );
  runGeneratedClientCheck();

  const manifestPath = path.join(ROOT, "openapi/provider-differences.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const intentional = manifest.intentionalDifferences;
  if (!Array.isArray(intentional))
    throw new Error(
      "provider-differences.json must define an intentionalDifferences array.",
    );

  let failures = 0;
  for (const version of ["v1", "v2"]) {
    const response = await fetch(`${origin}/swagger/${version}/swagger.json`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok)
      throw new Error(
        `Provider ${version} OpenAPI returned HTTP ${String(response.status)}.`,
      );
    const provider = await response.json();
    const snapshot = JSON.parse(
      await readFile(path.join(ROOT, `openapi/inventoryx-${version}.json`), "utf8"),
    );
    const comparison = compareOpenApiDocuments(
      snapshot,
      provider,
      version,
      intentional,
    );
    console.log(
      `${version}: snapshot ${String(comparison.expectedCount)} operations; provider ${String(comparison.actualCount)} operations.`,
    );
    for (const item of comparison.unexpected) {
      console.error(`  unrecorded ${item.direction}: ${item.operation}`);
      failures++;
    }
    for (const item of comparison.staleExceptions) {
      console.error(`  stale intentional difference: ${item}`);
      failures++;
    }
  }
  if (failures)
    throw new Error(
      `${String(failures)} provider OpenAPI difference(s) need review and an explicit manifest entry.`,
    );
  console.log(
    "Provider OpenAPI v1/v2 surfaces match their snapshots; all declared versioned differences are current.",
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
