import { describe, expect, it } from "vitest";

import type { LibraryEntry } from "../api/titles";
import { untrackedEntry } from "./tracker";
import { sortedWatchlist } from "./watchlist";

const entry = (tmdb: number, kind: "movie" | "tv", title: string, year: number | null, addedAt: number): LibraryEntry => ({
  ...untrackedEntry({ id: `title:${kind === "movie" ? "m" : "t"}${tmdb}`, kind, tmdb, title, year, poster: null }, addedAt),
});

const list = [entry(1, "movie", "Arrival", 2016, 3), entry(2, "tv", "Bloodhounds", 2023, 1), entry(3, "movie", "Dune", null, 2)];

describe("sortedWatchlist", () => {
  it("orders by when added, title or year", () => {
    expect(sortedWatchlist(list, "all", "added").map((e) => e.tmdb)).toEqual([1, 3, 2]);
    expect(sortedWatchlist(list, "all", "title").map((e) => e.tmdb)).toEqual([1, 2, 3]);
    expect(sortedWatchlist(list, "all", "year").map((e) => e.tmdb)).toEqual([2, 1, 3]);
  });

  it("keeps one kind without changing the original", () => {
    expect(sortedWatchlist(list, "tv", "added").map((e) => e.tmdb)).toEqual([2]);
    expect(list.map((e) => e.tmdb)).toEqual([1, 2, 3]);
  });
});
