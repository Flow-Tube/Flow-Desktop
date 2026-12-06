import { describe, expect, it } from "vitest";

import { formatRating, RATING_STEPS, ratingTone } from "./ratingScale";

describe("ratingTone", () => {
  it("steps from deep green to red at the legend's edges", () => {
    expect(ratingTone(9.4)).toContain("emerald-800");
    expect(ratingTone(9)).toContain("emerald-800");
    expect(ratingTone(8.99)).toContain("emerald-500");
    expect(ratingTone(8)).toContain("green-400");
    expect(ratingTone(7.2)).toContain("amber-400");
    expect(ratingTone(6)).toContain("red-300");
    expect(ratingTone(5.9)).toContain("red-600");
  });

  it("gives every legend step its own colour", () => {
    expect(new Set(RATING_STEPS.map(ratingTone)).size).toBe(RATING_STEPS.length);
  });
});

describe("formatRating", () => {
  it("shows one decimal", () => {
    expect(formatRating(8)).toBe("8.0");
    expect(formatRating(8.256)).toBe("8.3");
  });
});
