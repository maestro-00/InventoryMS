import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { authSessionFixture } from "../../../tests/fixtures/domain";
import { SessionDraftStore } from "./session-draft-store";
import { useSessionFormDraft } from "./use-session-form-draft";

const scope = {
  userId: authSessionFixture.userId,
  tenantId: authSessionFixture.tenantId,
  locationId: "location-a",
};
const identity = {
  formKind: "stockAdjustment" as const,
  recordId: "adjustment-1",
  locationId: "location-a",
};

afterEach(() => {
  sessionStorage.clear();
});

describe("useSessionFormDraft", () => {
  it.each([
    {
      formKind: "offlineResolution" as const,
      recordId: "rejected-sale-review",
      values: {
        rejectedSaleId: "rejected-1",
        resolution: "retryRelease",
        resolutionNote: "checked source sale",
      },
    },
    {
      formKind: "stockConflictResolution" as const,
      recordId: "stock-conflict-review",
      values: {
        conflictSaleId: "conflict-1",
        reasonCode: "counted shelf",
        adjustments: { "conflict-1:product-1": "-2" },
      },
    },
  ])(
    "restores allowlisted $formKind inputs after remount without crossing identity scope",
    async ({ formKind, recordId, values }) => {
      const store = new SessionDraftStore(sessionStorage);
      const draftIdentity = { formKind, recordId, locationId: scope.locationId };
      const { result, unmount } = renderHook(() =>
        useSessionFormDraft({ scope, identity: draftIdentity, ready: true, store }),
      );
      act(() => {
        result.current.save(values);
      });
      unmount();

      const remounted = renderHook(() =>
        useSessionFormDraft({ scope, identity: draftIdentity, ready: true, store }),
      );
      await waitFor(() => {
        expect(remounted.result.current.status).toBe("restored");
      });
      expect(remounted.result.current.values).toEqual(values);

      const otherScope = { ...scope, tenantId: "other-tenant" };
      const isolated = renderHook(() =>
        useSessionFormDraft({
          scope: otherScope,
          identity: draftIdentity,
          ready: true,
          store,
        }),
      );
      expect(isolated.result.current.status).toBe("missing");
      expect(isolated.result.current.values).toBeNull();

      act(() => {
        remounted.result.current.clear();
      });
      expect(store.load(scope, draftIdentity).status).toBe("missing");
    },
  );

  it("waits for current access and record validation before restoring scoped values", async () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({
      scope,
      identity,
      baseVersion: "v1",
      values: { quantity: "4", direction: "decrease" },
    });
    const { result, rerender } = renderHook(
      ({ ready, baseVersion }: { ready: boolean; baseVersion: string }) =>
        useSessionFormDraft({ scope, identity, baseVersion, ready, store }),
      { initialProps: { ready: false, baseVersion: "v1" } },
    );

    expect(result.current.status).toBe("waiting");
    expect(result.current.values).toBeNull();
    rerender({ ready: true, baseVersion: "v1" });

    await waitFor(() => {
      expect(result.current.status).toBe("restored");
    });
    expect(result.current.values).toEqual({ quantity: "4", direction: "decrease" });

    rerender({ ready: true, baseVersion: "v2" });
    expect(result.current.status).toBe("stale");
    expect(result.current.values).toBeNull();
    expect(result.current.staleValues).toEqual({
      quantity: "4",
      direction: "decrease",
    });
  });

  it("keeps values in memory and reports when browser storage is denied", () => {
    const denied = {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      removeItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      clear: () => undefined,
      key: () => null,
      get length() {
        return 0;
      },
    } satisfies Storage;
    const store = new SessionDraftStore(denied);
    const { result } = renderHook(() =>
      useSessionFormDraft({ scope, identity, ready: true, store }),
    );

    act(() => {
      result.current.save({ quantity: "5", direction: "increase" });
    });

    expect(result.current.status).toBe("unavailable");
    expect(result.current.storageWarning).toMatch(/reload recovery/i);
    expect(result.current.values).toEqual({ quantity: "5", direction: "increase" });
  });
});
