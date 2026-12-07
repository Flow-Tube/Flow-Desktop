import { describe, expect, it } from "vitest";

import { coverRect, SOFT_HEIGHT, SOFT_WIDTH } from "./softBackdrop";

describe("coverRect", () => {
  it("crops the sides of a poster to fill a wide frame", () => {
    const { sx, sy, sw, sh } = coverRect(500, 750, SOFT_WIDTH, SOFT_HEIGHT);
    expect(sw).toBe(500);
    expect(sh).toBeCloseTo(281.25);
    expect(sx).toBe(0);
    expect(sy).toBeCloseTo((750 - 281.25) / 2);
  });

  it("crops the top and bottom of a backdrop wider than the frame", () => {
    const { sx, sy, sw, sh } = coverRect(2000, 1000, SOFT_WIDTH, SOFT_HEIGHT);
    expect(sh).toBe(1000);
    expect(sw).toBeCloseTo(1000 * (16 / 9));
    expect(sx).toBeCloseTo((2000 - sw) / 2);
    expect(sy).toBe(0);
  });
});
