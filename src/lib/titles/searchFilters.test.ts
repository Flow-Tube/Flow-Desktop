import { describe, expect, it } from "vitest";

import type { TitleSummary } from "../api/titles";
import { hasFilters, searchYears, sortTitles } from "./searchFilters";
import { NO_FILTERS } from "./useTitleSearch";

const t = (id: number, rating: number | null, year: number | null): TitleSummary => ({
  id: `title:m${id}`, kind: "movie", tmdb: id, title: String(id), originalTitle: "", year, overview: "", poster: null, backdrop: null, rating,
});

describe("search filters", () => {
  it("knows when anything narrows the results", () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, kind: "movie" })).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, minRating: 7 })).toBe(true);
  });

  it("sorts by rating or year and keeps relevance as it came", () => {
    const items = [t(1, 6, 2001), t(2, 8, 1999), t(3, null, 2024)];
    expect(sortTitles(items, "relevance").map((i) => i.tmdb)).toEqual([1, 2, 3]);
    expect(sortTitles(items, "rating").map((i) => i.tmdb)).toEqual([2, 1, 3]);
    expect(sortTitles(items, "newest").map((i) => i.tmdb)).toEqual([3, 1, 2]);
  });

  it("offers years up to next year", () => {
    const years = searchYears(new Date(2026, 11, 1));
    expect([years[0], years[years.length - 1]]).toEqual([2027, 1920]);
  });
});
