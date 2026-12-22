import { describe, expect, it } from "vitest";

import { phoneDragTarget } from "./phonePlayerDrag";

describe("phoneDragTarget", () => {
  it("springs back from a short, slow drag", () => {
    expect(phoneDragTarget(0.92, 40)).toBe(1);
  });

  it("closes past a fifth of the screen", () => {
    expect(phoneDragTarget(0.7, 0)).toBe(0);
  });

  it("follows a flick either way", () => {
    expect(phoneDragTarget(0.97, 900)).toBe(0);
    expect(phoneDragTarget(0.5, -900)).toBe(1);
  });
});
