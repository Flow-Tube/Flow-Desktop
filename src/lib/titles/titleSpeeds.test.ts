import { describe, expect, it } from "vitest";

import { stepSpeed } from "./titleSpeeds";

describe("stepSpeed", () => {
  const presets = [0.5, 1, 1.3, 2.5];

  it("moves to the next preset up or down", () => {
    expect(stepSpeed(presets, 1, 1)).toBe(1.3);
    expect(stepSpeed(presets, 1, -1)).toBe(0.5);
  });

  it("moves from a slider speed between two presets to the nearer one on that side", () => {
    expect(stepSpeed(presets, 1.7, 1)).toBe(2.5);
    expect(stepSpeed(presets, 1.7, -1)).toBe(1.3);
  });

  it("stays put at either end", () => {
    expect(stepSpeed(presets, 2.5, 1)).toBeNull();
    expect(stepSpeed(presets, 0.5, -1)).toBeNull();
  });
});
