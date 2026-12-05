import { describe, expect, it } from "vitest";

import type { ListItem } from "../api/titleLists";
import { canReorder, listItemOf, moveItem, sortedList } from "./titleLists";

const item = (tmdb: number, title: string, kind: "movie" | "tv", year: number, addedAt: number): ListItem => ({
  ...listItemOf({ kind, tmdb, title, year, poster: null }),
  addedAt,
});

describe("Movies & TV lists", () => {
  const items = [item(603, "The Matrix", "movie", 1999, 3), item(1399, "Game of Thrones", "tv", 2011, 1), item(27205, "Inception", "movie", 2010, 2)];

  it("keeps a card's title as a list item", () => {
    expect(listItemOf({ kind: "tv", tmdb: 1399, title: "GoT", year: null, poster: "/p.jpg" })).toEqual({
      id: "title:t1399",
      kind: "tv",
      tmdb: 1399,
      title: "GoT",
      year: null,
      poster: "/p.jpg",
      addedAt: 0,
    });
  });

  it("shows the list in its own order or the Library's, with one kind kept", () => {
    expect(sortedList(items, "all", "manual").map((i) => i.tmdb)).toEqual([603, 1399, 27205]);
    expect(sortedList(items, "movie", "manual").map((i) => i.tmdb)).toEqual([603, 27205]);
    expect(sortedList(items, "all", "title").map((i) => i.tmdb)).toEqual([1399, 27205, 603]);
    expect(sortedList(items, "all", "added").map((i) => i.tmdb)).toEqual([603, 27205, 1399]);
    expect(sortedList(items, "tv", "year").map((i) => i.tmdb)).toEqual([1399]);
  });

  it("lets the whole list in its own order be dragged", () => {
    expect(canReorder("all", "manual")).toBe(true);
    expect(canReorder("movie", "manual")).toBe(false);
    expect(canReorder("all", "title")).toBe(false);
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a"], 3, 0)).toEqual(["a"]);
  });
});
