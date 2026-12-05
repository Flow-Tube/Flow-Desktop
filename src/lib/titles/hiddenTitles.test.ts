import { describe, expect, it } from "vitest";

import type { LibraryEntry } from "../api/titles";
import { completedKeys, withoutCompleted } from "./hiddenTitles";

const entry = (kind: "movie" | "tv", tmdb: number, status: LibraryEntry["status"]) => ({ kind, tmdb, status }) as LibraryEntry;

describe("hidden titles", () => {
  it("counts only finished titles as watched", () => {
    const keys = completedKeys([entry("movie", 603, "completed"), entry("tv", 1399, "watching"), entry("tv", 2316, "completed"), entry("movie", 1, "dropped")]);
    expect([...keys].sort()).toEqual(["movie:603", "tv:2316"]);
  });

  it("leaves finished titles out and keeps the same list when none are", () => {
    const items = [
      { kind: "movie" as const, tmdb: 603 },
      { kind: "tv" as const, tmdb: 603 },
    ];
    expect(withoutCompleted(items, new Set(["movie:603"]))).toEqual([{ kind: "tv", tmdb: 603 }]);
    expect(withoutCompleted(items, new Set(["movie:1"]))).toBe(items);
    expect(withoutCompleted(items, new Set())).toBe(items);
  });
});
