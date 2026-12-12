import { describe, expect, it } from "vitest";
import {
  evaluateDestinationAccess,
  type DestinationDefinition,
} from "./destination-registry";
import { authSessionFixture } from "../../../tests/fixtures/domain";

const purchasing: DestinationDefinition = {
  id: "purchasing",
  group: "Purchasing",
  route: "/purchasing",
  title: "Purchasing",
  description: "Manage purchase orders and receipts.",
  requiredPermission: "ManagePurchasing",
  planFeature: "purchaseOrders",
  requiredPlanLabel: "Professional",
};

describe("role and subscription aware navigation", () => {
  it("hides destinations forbidden by the current role", () => {
    const result = evaluateDestinationAccess(purchasing, {
      session: {
        ...authSessionFixture,
        locationScope: [...authSessionFixture.locationScope],
        role: "Cashier",
        permissions: ["Sell"],
      },
      accessContext: {
        accessMode: "normal",
        effectiveFeatures: { purchaseOrders: true },
        requiredPlanLabels: {},
      },
    });
    expect(result).toMatchObject({
      visible: false,
      state: "forbidden",
      canFetch: false,
    });
  });

  it("keeps an allowed but excluded destination visible with the required plan and owner handoff", () => {
    const result = evaluateDestinationAccess(purchasing, {
      session: {
        ...authSessionFixture,
        locationScope: [...authSessionFixture.locationScope],
        role: "Manager",
        permissions: ["ManagePurchasing"],
      },
      accessContext: {
        accessMode: "normal",
        effectiveFeatures: { purchaseOrders: false },
        requiredPlanLabels: { purchaseOrders: "Professional" },
      },
    });
    expect(result).toMatchObject({
      visible: true,
      state: "planLocked",
      canFetch: false,
      requiredPlanLabel: "Professional",
      nextAction: "contactOwner",
    });
  });

  it("does not guess access or fetch protected content while access context is unavailable", () => {
    const result = evaluateDestinationAccess(purchasing, {
      session: {
        ...authSessionFixture,
        locationScope: [...authSessionFixture.locationScope],
        permissions: ["ManagePurchasing"],
      },
      accessContext: null,
    });
    expect(result).toMatchObject({ visible: false, state: "unknown", canFetch: false });
  });
});
