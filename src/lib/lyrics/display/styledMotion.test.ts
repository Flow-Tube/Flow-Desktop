import { describe, expect, it } from "vitest";

import { drawsLetters, heldLetter, lineExitMs, shrinkingGlow, wobbleShare } from "./styledMotion";

describe("the lyrics styles beside Cadence", () => {
  it("draw letter by letter, unlike the ones drawn word by word", () => {
    expect((["cadence", "apple_music", "braccato", "classic", "calm"] as const).map(drawsLetters)).toEqual([true, true, true, false, false]);
    expect(lineExitMs("apple_music")).toBe(600);
    expect(lineExitMs("cadence")).toBe(680);
  });

  it("lift a held word's letters one after the other and let the swell go again", () => {
    const at = (ms: number, letter: number) => heldLetter(ms, 0, 2000, letter, 4);
    expect(at(0, 0)).toEqual({ lift: 0, swell: 0 });
    expect(at(700, 0).lift).toBeGreaterThan(at(700, 2).lift);
    expect(at(1200, 0).swell).toBeGreaterThan(0.2);
    expect(at(20_000, 0).lift).toBeCloseTo(1, 3);
    expect(at(20_000, 0).swell).toBe(0);
  });

  it("sway a word briefly and shrink the glow of a long one away", () => {
    expect([wobbleShare(0), wobbleShare(1000)]).toEqual([0, 0]);
    expect(wobbleShare(200)).toBeGreaterThan(0.5);
    expect(shrinkingGlow(100, 1000)).toBe(0);
    expect(shrinkingGlow(100, 2000)).toBeGreaterThan(shrinkingGlow(1500, 2000));
    expect(shrinkingGlow(2400, 2000)).toBe(0);
  });
});
