import { describe, expect, it } from "vitest";

import { valueAtPointer } from "./StarRating";

describe("valueAtPointer", () => {
  const stars = { left: 100, width: 100 };

  it("reads halves of each star across the stars' own width", () => {
    expect(valueAtPointer(101, stars)).toBe(1);
    expect(valueAtPointer(115, stars)).toBe(2);
    expect(valueAtPointer(195, stars)).toBe(10);
  });

  it("gives five stars at the last star, not only at the far end of a stretched box", () => {
    expect(valueAtPointer(200, stars)).toBe(10);
    expect(valueAtPointer(600, stars)).toBe(10);
    expect(valueAtPointer(50, stars)).toBe(1);
  });
});
