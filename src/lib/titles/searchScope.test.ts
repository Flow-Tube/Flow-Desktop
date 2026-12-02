import { describe, expect, it } from "vitest";

import { isTitlesSearchPlace, scopeSwitchPath, searchTeaches } from "./searchScope";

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

describe("switching a search between Movies & TV and YouTube", () => {
  it("marks words carried over to YouTube, so FlowNeuro doesn't learn them", () => {
    const path = scopeSwitchPath("dune part two", "youtube");
    expect(path).toBe("/search?q=dune%20part%20two&from=titles");
    expect(searchTeaches(path.slice(path.indexOf("?")))).toBe(false);
  });

  it("learns from a search typed on the YouTube side", () => {
    expect(searchTeaches("?q=dune%20part%20two")).toBe(true);
  });

  it("opens the Movies & TV side with its scope", () => {
    expect(scopeSwitchPath("dune", "titles")).toBe("/search?q=dune&scope=titles");
  });
});
