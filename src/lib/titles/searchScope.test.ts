import { describe, expect, it } from "vitest";

import { isTitlesSearchPlace } from "./searchScope";

describe("isTitlesSearchPlace", () => {
  it("searches Movies & TV from its own pages and searches", () => {
    expect(isTitlesSearchPlace("/titles", "")).toBe(true);
    expect(isTitlesSearchPlace("/titles/tv/1399", "")).toBe(true);
    expect(isTitlesSearchPlace("/library/titles", "")).toBe(true);
    expect(isTitlesSearchPlace("/search", "?q=dune&scope=titles")).toBe(true);
  });

  it("searches YouTube everywhere else", () => {
    expect(isTitlesSearchPlace("/", "")).toBe(false);
    expect(isTitlesSearchPlace("/search", "?q=dune")).toBe(false);
    expect(isTitlesSearchPlace("/library", "")).toBe(false);
    expect(isTitlesSearchPlace("/titlesque", "")).toBe(false);
  });
});
