import { describe, expect, it } from "vitest";
import { compareOpenApiDocuments } from "../../scripts/openapi-provider-check.mjs";

const snapshot = {
  paths: {
    "/api/v1/products": { get: { operationId: "Products_Get" } },
    "/api/v2/operations/{id}": { get: { operationId: "Operations_GetById" } },
  },
};

describe("running-provider OpenAPI surface comparison", () => {
  it("accepts matching versioned snapshots", () => {
    const result = compareOpenApiDocuments(snapshot, structuredClone(snapshot), "v2");
    expect(result.unexpected).toEqual([]);
    expect(result.staleExceptions).toEqual([]);
  });

  it("requires an explicit reason for additive provider operations", () => {
    const provider = {
      paths: {
        ...snapshot.paths,
        "/api/v2/counts": { get: { operationId: "Counts_List" } },
      },
    };
    const result = compareOpenApiDocuments(snapshot, provider, "v2");
    expect(result.unexpected).toEqual([
      { version: "v2", direction: "provider-only", operation: "get /api/v2/counts" },
    ]);
    const accepted = compareOpenApiDocuments(snapshot, provider, "v2", [
      {
        version: "v2",
        direction: "provider-only",
        operation: "get /api/v2/counts",
        reason: "Approved additive endpoint pending snapshot regeneration.",
      },
    ]);
    expect(accepted.unexpected).toEqual([]);
    expect(accepted.staleExceptions).toEqual([]);
  });

  it("rejects stale exception records and missing provider routes", () => {
    const result = compareOpenApiDocuments(snapshot, { paths: {} }, "v1", [
      {
        version: "v1",
        direction: "provider-only",
        operation: "get /api/v1/removed",
        reason: "No longer present.",
      },
    ]);
    expect(result.unexpected).toHaveLength(2);
    expect(result.staleExceptions).toEqual(["provider-only get /api/v1/removed"]);
  });
});
