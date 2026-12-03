import { describe, expect, it } from "vitest";

import { BADGE_HIDDEN_PX, badgeFrame, badgeSide } from "./swipeBadge";

describe("badgeFrame", () => {
  it("starts outside the edge and is fully in before the line", () => {
    const start = badgeFrame(0, false);
    expect(start.inward).toBe(-BADGE_HIDDEN_PX);
    expect(start.entry).toBe(0);
    expect(start.ring).toBeCloseTo(0);
    const settled = badgeFrame(0.75, false);
    expect(settled.inward).toBeCloseTo(0);
    expect(settled.entry).toBe(1);
    expect(settled.ring).toBeLessThan(100);
  });

  it("draws the whole ring on the line and is pulled a little further past it", () => {
    expect(badgeFrame(1, false).ring).toBeCloseTo(100);
    const past = badgeFrame(3, false);
    expect(past.inward).toBeGreaterThan(0);
    expect(past.inward).toBeLessThan(12);
    expect(past.ring).toBeCloseTo(100);
  });

  it("fades in place with reduced motion", () => {
    const frame = badgeFrame(0.3, true);
    expect(frame.inward).toBe(0);
    expect(frame.opacity).toBeCloseTo(0.4);
  });
});

describe("badgeSide", () => {
  it("shows back at the start of the line and forward at its end", () => {
    expect(badgeSide(-1, false)).toBe("left");
    expect(badgeSide(1, false)).toBe("right");
    expect(badgeSide(-1, true)).toBe("right");
    expect(badgeSide(1, true)).toBe("left");
  });
});
