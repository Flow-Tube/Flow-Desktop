import { describe, expect, it } from "vitest";
import { shelfNearEnd } from "./ShelfScroller";

describe("shelfNearEnd", () => {
  it("is false while more than a shelf width is left to scroll", () => {
    expect(shelfNearEnd(0, 3000, 1300)).toBe(false);
    expect(shelfNearEnd(1600, 3000, 1300)).toBe(false);
  });

  it("is true within one shelf width of the end, and at the end", () => {
    expect(shelfNearEnd(1700, 3000, 1300)).toBe(true);
    expect(shelfNearEnd(3000, 3000, 1300)).toBe(true);
  });

  it("is true for a shelf that does not fill its width, so it keeps adding until it does", () => {
    expect(shelfNearEnd(0, 0, 1300)).toBe(true);
    expect(shelfNearEnd(0, 400, 1300)).toBe(true);
  });
});
