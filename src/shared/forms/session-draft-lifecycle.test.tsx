import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { authSessionFixture } from "../../../tests/fixtures/domain";
import { AppProviders } from "../../app/providers/app-providers";
import { SessionManager } from "../auth/session-manager";
import { SessionDraftStore } from "./session-draft-store";
import {
  createMutationHandle,
  listMutationHandles,
} from "../api/client/operation-recovery";
import {
  billingPaymentIntentStorageKey,
  billingRecoveryStorageKey,
} from "../auth/billing-recovery-storage";

const draft = {
  formKind: "stockAdjustment" as const,
  recordId: "adjustment-lifecycle",
  locationId: "location-a",
};
const scope = {
  userId: authSessionFixture.userId,
  tenantId: authSessionFixture.tenantId,
  locationId: "location-a",
};

function createManager(fetchImpl?: typeof fetch) {
  return new SessionManager({
    origin: "http://localhost:5088",
    ...(fetchImpl ? { fetchImpl } : {}),
  });
}

function sessionRecord(overrides: { userId?: string; tenantId?: string } = {}) {
  return {
    ...authSessionFixture,
    ...overrides,
    permissions: [...authSessionFixture.permissions],
    locationScope: [...authSessionFixture.locationScope],
    accessToken: "access",
    refreshToken: "refresh",
  };
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("AppProviders session draft lifecycle", () => {
  it("preserves drafts and recovery handles on refresh, then clears them on sign-out", async () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({ scope, identity: draft, values: { quantity: "3" } });
    const operationHandle = await createMutationHandle({
      tenantId: scope.tenantId,
      userId: scope.userId,
      operationKind: "stock.adjustment",
      payload: { quantity: "3" },
    });
    sessionStorage.setItem(
      billingRecoveryStorageKey(scope),
      JSON.stringify({ intentId: "safe-pending-ref" }),
    );
    sessionStorage.setItem(billingPaymentIntentStorageKey(scope), "safe-pending-ref");
    sessionStorage.setItem(
      `staffInvitation:${scope.tenantId}:${scope.userId}`,
      JSON.stringify({ email: "staff@example.com" }),
    );
    sessionStorage.setItem(
      `businessProfile:${scope.tenantId}:${scope.userId}`,
      JSON.stringify({ profile: { name: "Saved draft" } }),
    );
    const manager = createManager(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ accessToken: "next-access", refreshToken: "next-refresh" }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    );
    manager.setSession(sessionRecord());
    render(
      <AppProviders manager={manager}>
        <div>test child</div>
      </AppProviders>,
    );

    await manager.refresh();
    expect(store.load(scope, draft).status).toBe("restored");
    expect(
      listMutationHandles({ tenantId: scope.tenantId, userId: scope.userId }),
    ).toEqual([operationHandle]);
    expect(sessionStorage.getItem(billingPaymentIntentStorageKey(scope))).toBe(
      "safe-pending-ref",
    );

    manager.signOut();
    await waitFor(() => {
      expect(store.load(scope, draft).status).toBe("missing");
    });
    expect(
      listMutationHandles({ tenantId: scope.tenantId, userId: scope.userId }),
    ).toEqual([]);
    expect(sessionStorage.getItem(billingPaymentIntentStorageKey(scope))).toBeNull();
    expect(sessionStorage.getItem(billingRecoveryStorageKey(scope))).toBeNull();
    expect(
      sessionStorage.getItem(`staffInvitation:${scope.tenantId}:${scope.userId}`),
    ).toBeNull();
    expect(
      sessionStorage.getItem(`businessProfile:${scope.tenantId}:${scope.userId}`),
    ).toBeNull();
  });

  it("clears the previous identity when the authenticated user or tenant changes", async () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({ scope, identity: draft, values: { quantity: "3" } });
    const manager = createManager();
    manager.setSession(sessionRecord());
    render(
      <AppProviders manager={manager}>
        <div>test child</div>
      </AppProviders>,
    );

    manager.setSession(
      sessionRecord({ userId: "different-user", tenantId: "different-tenant" }),
    );

    await waitFor(() => {
      expect(store.load(scope, draft).status).toBe("missing");
    });
  });

  it("clears session drafts when another tab broadcasts sign-out", async () => {
    const store = new SessionDraftStore(sessionStorage);
    store.save({ scope, identity: draft, values: { quantity: "3" } });
    const manager = createManager();
    manager.setSession(sessionRecord());
    render(
      <AppProviders manager={manager}>
        <div>test child</div>
      </AppProviders>,
    );

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "inventoryx.session-invalidation.v1",
        newValue: JSON.stringify({ type: "sign-out", at: Date.now() }),
      }),
    );

    await waitFor(() => {
      expect(store.load(scope, draft).status).toBe("missing");
    });
  });
});
