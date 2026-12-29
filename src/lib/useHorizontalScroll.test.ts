import { describe, expect, it } from "vitest";
import { nearScrollEnd } from "./useHorizontalScroll";

describe("nearScrollEnd", () => {
  it("is false while more than a shelf width is left to scroll", () => {
    expect(nearScrollEnd(0, 3000, 1300)).toBe(false);
    expect(nearScrollEnd(1600, 3000, 1300)).toBe(false);
  });

  it("is true within one shelf width of the end, and at the end", () => {
    expect(nearScrollEnd(1700, 3000, 1300)).toBe(true);
    expect(nearScrollEnd(3000, 3000, 1300)).toBe(true);
  });

  it("is true for a shelf that does not fill its width, so it keeps adding until it does", () => {
    expect(nearScrollEnd(0, 0, 1300)).toBe(true);
    expect(nearScrollEnd(0, 400, 1300)).toBe(true);
  });
});
