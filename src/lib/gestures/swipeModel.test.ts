import { describe, expect, it } from "vitest";

import { feedSwipe, newSwipe, rubberBand, swipeCommits, swipeProgress, SWIPE_FULL_PX, SWIPE_LINE } from "./swipeModel";

/** Feeds `steps` events of `px` each, `ms` apart, starting after an axis lock at `startPx`. */
function swipe(startPx: number, px: number, steps: number, ms = 16, detectMomentum = false) {
  const model = newSwipe(startPx, 0);
  let now = 0;
  let lifted = false;
  for (let i = 0; i < steps && !lifted; i += 1) {
    now += ms;
    lifted = feedSwipe(model, px, now, detectMomentum);
  }
  return { model, lifted, now };
}

describe("swipe model", () => {
  it("commits a slow drag past the line", () => {
    const { model } = swipe(-12, -4, 50, 16);
    expect(model.amount * SWIPE_FULL_PX).toBeGreaterThan(SWIPE_LINE * SWIPE_FULL_PX);
    model.speed = 0;
    expect(swipeCommits(model)).toBe(true);
  });

  it("cancels a slow short drag", () => {
    const { model } = swipe(-12, -2, 20, 16);
    model.speed = 0;
    expect(swipeCommits(model)).toBe(false);
  });

  it("commits a fast short flick", () => {
    const { model } = swipe(-12, -24, 4, 8);
    expect(model.amount * SWIPE_FULL_PX).toBeLessThan(120);
    expect(swipeCommits(model)).toBe(true);
  });

  it("cancels a 125 px swipe at an ordinary speed", () => {
    // From a test on a MacBook trackpad: 125 px with little speed at lift went back at 120 px.
    const { model } = swipe(-13, -8, 14, 16);
    expect(Math.round(model.amount * SWIPE_FULL_PX)).toBe(125);
    model.speed = 0.06 * (480 / SWIPE_FULL_PX);
    expect(swipeCommits(model)).toBe(false);
  });

  it("cancels when the fingers slide back before lifting", () => {
    const { model, now } = swipe(-12, -8, 20, 16);
    expect(swipeCommits(model)).toBe(true);
    let at = now;
    for (let i = 0; i < 4; i += 1) feedSwipe(model, 6, (at += 16), false);
    expect(swipeCommits(model)).toBe(false);
  });

  it("never goes below zero when sliding back past the start", () => {
    const model = newSwipe(-12, 0);
    feedSwipe(model, 200, 16, false);
    expect(model.amount).toBe(0);
  });

  it("sees the lift when momentum starts shrinking, and judges the lift speed", () => {
    const model = newSwipe(-12, 0);
    let now = 0;
    for (const px of [-6, -7, -6, -6]) feedSwipe(model, px, (now += 16), true);
    const lifted = [-6.5, -6, -5.5, -5].map((px) => feedSwipe(model, px, (now += 16), true));
    expect(lifted).toEqual([false, false, false, true]);
    expect(model.liftSpeed).not.toBeNull();
    expect(swipeCommits(model)).toBe(false);
  });

  it("does not look for momentum when the platform reports the lift", () => {
    const { lifted } = swipe(-12, -10, 3, 16, false);
    expect(lifted).toBe(false);
    const model = newSwipe(-12, 0);
    const shrinking = [-10, -9, -8, -7].map((px, i) => feedSwipe(model, px, (i + 1) * 16, false));
    expect(shrinking.every((value) => !value)).toBe(true);
  });

  it("reads progress against the line, and works the same way forward", () => {
    const model = newSwipe(SWIPE_LINE * SWIPE_FULL_PX, 0);
    expect(model.sign).toBe(1);
    expect(swipeProgress(model)).toBeCloseTo(1);
  });
});

describe("rubberBand", () => {
  it("grows ever more slowly and never passes its limit", () => {
    expect(rubberBand(0, 12)).toBe(0);
    expect(rubberBand(-5, 12)).toBe(0);
    const small = rubberBand(5, 12);
    const large = rubberBand(500, 12);
    expect(small).toBeGreaterThan(0);
    expect(large).toBeLessThan(12);
    expect(large).toBeGreaterThan(small);
  });
});
