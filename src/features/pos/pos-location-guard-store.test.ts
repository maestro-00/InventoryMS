import { afterEach, describe, expect, it } from "vitest";
import {
  clearPosLocationGuard,
  getPosLocationGuardState,
  isPosLocationSwitchBlocked,
  setPosCartActive,
  setPosPreparedShiftActive,
} from "./pos-location-guard-store";

afterEach(() => {
  clearPosLocationGuard();
});

describe("POS location switch protection", () => {
  it("blocks a location switch for an active cart or prepared shift until explicitly discarded", () => {
    setPosCartActive(true);
    expect(isPosLocationSwitchBlocked()).toBe(true);
    expect(getPosLocationGuardState()).toEqual({
      cartActive: true,
      preparedShiftActive: false,
    });

    setPosPreparedShiftActive(true);
    expect(getPosLocationGuardState()).toEqual({
      cartActive: true,
      preparedShiftActive: true,
    });
    clearPosLocationGuard();

    expect(isPosLocationSwitchBlocked()).toBe(false);
    expect(getPosLocationGuardState()).toEqual({
      cartActive: false,
      preparedShiftActive: false,
    });
  });
});
