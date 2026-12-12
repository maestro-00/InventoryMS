import { afterEach, describe, expect, it } from "vitest";
import {
  SESSION_DRAFT_SCHEMA_VERSION,
  SessionDraftStore,
  type DraftIdentity,
  type DraftScope,
} from "./session-draft-store";

const scope: DraftScope = {
  userId: "user-a",
  tenantId: "tenant-a",
  locationId: "location-a",
};

const identity: DraftIdentity = {
  formKind: "stockAdjustment",
  recordId: "adjustment-a",
  locationId: "location-a",
};

afterEach(() => {
  sessionStorage.clear();
});

describe("SessionDraftStore", () => {
  it("round trips only a supported version under the same identity and scope", () => {
    const store = new SessionDraftStore(sessionStorage);
    const input = {
      scope,
      identity,
      baseVersion: "v7",
      values: { productId: "product-a", quantity: "4", direction: "decrease" },
    };

    expect(store.save(input)).toEqual({ status: "saved" });
    expect(store.load(scope, identity, { baseVersion: "v7" })).toMatchObject({
      status: "restored",
      draft: { schemaVersion: SESSION_DRAFT_SCHEMA_VERSION, values: input.values },
    });
  });

  it("never restores across users, tenants, locations, records, or form kinds", () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({ scope, identity, values: { quantity: "4" } });

    expect(store.load({ ...scope, userId: "user-b" }, identity).status).toBe("missing");
    expect(store.load({ ...scope, tenantId: "tenant-b" }, identity).status).toBe(
      "missing",
    );
    expect(store.load({ ...scope, locationId: "location-b" }, identity).status).toBe(
      "missing",
    );
    expect(store.load(scope, { ...identity, recordId: "adjustment-b" }).status).toBe(
      "missing",
    );
    expect(store.load(scope, { ...identity, formKind: "openingStock" }).status).toBe(
      "missing",
    );
  });

  it("requires record-version review when the saved base version is stale", () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({ scope, identity, baseVersion: "v7", values: { quantity: "4" } });

    expect(store.load(scope, identity, { baseVersion: "v8" })).toMatchObject({
      status: "stale",
      draft: { values: { quantity: "4" }, baseVersion: "v7" },
    });
  });

  it("rejects unknown schema versions instead of deserializing them", () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({ scope, identity, values: { quantity: "4" } });
    const key = store.storageKey(scope, identity);
    const rawSaved = sessionStorage.getItem(key);
    expect(rawSaved).not.toBeNull();
    const saved: unknown = JSON.parse(rawSaved ?? "{}");
    expect(saved).toBeTypeOf("object");
    if (typeof saved !== "object" || saved === null || Array.isArray(saved))
      throw new Error("Expected a saved draft object.");
    sessionStorage.setItem(key, JSON.stringify({ ...saved, schemaVersion: 999 }));

    expect(store.load(scope, identity).status).toBe("unsupported-schema");
  });

  it("reports denied and quota-limited storage without throwing", () => {
    const denied = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      get length() {
        return 0;
      },
    } satisfies Storage;
    const quota = {
      ...denied,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    } satisfies Storage;

    expect(new SessionDraftStore(denied).save({ scope, identity, values: {} })).toEqual(
      {
        status: "unavailable",
        reason: "denied",
      },
    );
    expect(new SessionDraftStore(quota).save({ scope, identity, values: {} })).toEqual({
      status: "unavailable",
      reason: "quota",
    });
  });

  it("clears only the matching record draft or current user and tenant scope", () => {
    const store = new SessionDraftStore(sessionStorage);
    const other = { ...scope, userId: "user-b" };
    store.save({ scope, identity, values: { quantity: "4" } });
    store.save({
      scope,
      identity: { ...identity, recordId: "adjustment-b" },
      values: {},
    });
    store.save({ scope: other, identity, values: {} });

    store.clear(scope, identity);
    expect(store.load(scope, identity).status).toBe("missing");
    expect(store.load(scope, { ...identity, recordId: "adjustment-b" }).status).toBe(
      "restored",
    );
    expect(store.load(other, identity).status).toBe("restored");

    store.clearScope(scope);
    expect(store.load(scope, { ...identity, recordId: "adjustment-b" }).status).toBe(
      "missing",
    );
    expect(store.load(other, identity).status).toBe("restored");
  });
});
