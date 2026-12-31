import { describe, expect, it } from "vitest";
import {
  SHORT_HOLD_MOVE_CANCEL_PX,
  SHORT_SPEED_LOCK_DRAG_PX,
  classifyShortHoldZone,
  didDragDownToLockSpeed,
  didExceedHoldCancelDistance,
  getShortsClearScreen,
  setShortsClearScreen,
} from "./shortTouchGesture";

describe("classifyShortHoldZone", () => {
  it("treats left and right 25% edges as edge zones for 2x speed", () => {
    expect(classifyShortHoldZone(0, 400)).toBe("edge");
    expect(classifyShortHoldZone(100, 400)).toBe("edge");
    expect(classifyShortHoldZone(300, 400)).toBe("edge");
    expect(classifyShortHoldZone(399, 400)).toBe("edge");
  });

  it("treats the middle 50% as the center zone for opening Shorts settings", () => {
    expect(classifyShortHoldZone(101, 400)).toBe("center");
    expect(classifyShortHoldZone(200, 400)).toBe("center");
    expect(classifyShortHoldZone(299, 400)).toBe("center");
  });

  it("falls back to center for invalid widths", () => {
    expect(classifyShortHoldZone(10, 0)).toBe("center");
    expect(classifyShortHoldZone(10, Number.NaN)).toBe("center");
  });
});

describe("hold cancellation and downward speed-lock thresholds", () => {
  it("cancels a pending hold only once movement exceeds the swipe slop", () => {
    expect(didExceedHoldCancelDistance(0, 0)).toBe(false);
    expect(didExceedHoldCancelDistance(0, SHORT_HOLD_MOVE_CANCEL_PX)).toBe(false);
    expect(didExceedHoldCancelDistance(0, SHORT_HOLD_MOVE_CANCEL_PX + 1)).toBe(true);
    expect(didExceedHoldCancelDistance(9, 9)).toBe(true);
  });

  it("locks speed only when dragging downward past the lock threshold", () => {
    expect(didDragDownToLockSpeed(-100)).toBe(false);
    expect(didDragDownToLockSpeed(SHORT_SPEED_LOCK_DRAG_PX - 1)).toBe(false);
    expect(didDragDownToLockSpeed(SHORT_SPEED_LOCK_DRAG_PX)).toBe(true);
    expect(didDragDownToLockSpeed(SHORT_SPEED_LOCK_DRAG_PX + 40)).toBe(true);
  });
});

describe("shared Clear screen state", () => {
  it("toggles cleanly between hidden and visible", () => {
    setShortsClearScreen(false);
    expect(getShortsClearScreen()).toBe(false);
    setShortsClearScreen(true);
    expect(getShortsClearScreen()).toBe(true);
    setShortsClearScreen(false);
    expect(getShortsClearScreen()).toBe(false);
  });
});
