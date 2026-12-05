import { describe, expect, it } from "vitest";

import type { TitleSummary } from "../api/titles";
import { activeTitleFilters, decadeOf, hasFilters, sortTitles } from "./searchFilters";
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

  it("lists what is on as chips that turn it off", () => {
    const filters = { ...NO_FILTERS, kind: "movie" as const, genres: [878], yearFrom: 2010, yearTo: 2019, minVotes: 1000 };
    const active = activeTitleFilters(filters, (id) => (id === 878 ? "Science Fiction" : undefined));
    expect(active.map((a) => a.label)).toEqual(["Science Fiction", "2010s", "1,000+ votes"]);
    expect(active[1]!.without(filters)).toMatchObject({ yearFrom: null, yearTo: null });
    expect(decadeOf({ yearFrom: null, yearTo: 1989 })).toBe("older");
  });

  it("shows anime's own filters for anime", () => {
    const filters = { ...NO_FILTERS, kind: "anime" as const, formats: ["TV_SHORT"], status: "RELEASING", animeGenres: ["Mecha"], minVotes: 100 };
    expect(activeTitleFilters(filters, () => undefined).map((a) => a.label)).toEqual(["Tv short", "Airing", "Mecha"]);
  });

  it("sorts by score or year and keeps the source's order otherwise", () => {
    const items = [t(1, 6, 2001), t(2, 8, 1999), t(3, null, 2024)];
    expect(sortTitles(items, "relevance").map((i) => i.tmdb)).toEqual([1, 2, 3]);
    expect(sortTitles(items, "score").map((i) => i.tmdb)).toEqual([2, 1, 3]);
    expect(sortTitles(items, "newest").map((i) => i.tmdb)).toEqual([3, 1, 2]);
  });
});
