import { describe, expect, it } from "vitest";

import { rowTitle } from "./rowTitles";

describe("rowTitle", () => {
  it("names fixed rows, service rows and rows like a title", () => {
    expect(rowTitle("koreanShows", null)).toBe("Korean dramas");
    expect(rowTitle("netflix", "Netflix")).toBe("Popular on Netflix");
    expect(rowTitle("becauseWatched", "The Matrix")).toBe("Because you watched The Matrix");
    expect(rowTitle("similar:movie:603", "The Matrix")).toBe("More like The Matrix");
  });

  it("hides rows it can't name", () => {
    expect(rowTitle("somethingNew", null)).toBeNull();
    expect(rowTitle("netflix", null)).toBeNull();
    expect(rowTitle("similar:movie:603", null)).toBeNull();
  });
});
