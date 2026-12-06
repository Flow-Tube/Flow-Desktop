import { describe, expect, it } from "vitest";

import type { DiaryEntry } from "../api/titleTracker";
import { diaryMonths, fromDateInput, ownerIdOf, toDateInput } from "./diary";

const line = (id: number, watchedAt: number | null): DiaryEntry => ({
  id,
  mediaId: "title:m1",
  titleId: "title:m1",
  kind: "movie",
  tmdb: 1,
  title: "A",
  poster: null,
  season: null,
  episode: null,
  episodes: null,
  watchedAt,
  rewatch: false,
  rating: null,
  note: null,
  source: "manual",
  createdAt: 0,
});

describe("diary", () => {
  it("groups lines by month in their order, undated last", () => {
    const months = diaryMonths([
      line(1, new Date(2026, 10, 20).getTime()),
      line(2, new Date(2026, 10, 2).getTime()),
      line(3, new Date(2026, 8, 30).getTime()),
      line(4, null),
    ]);
    expect(months.map((m) => [m.key, m.entries.map((e) => e.id)])).toEqual([
      ["2026-11", [1, 2]],
      ["2026-09", [3]],
      ["before", [4]],
    ]);
    expect(months[2]?.start).toBeNull();
  });

  it("reads a date field back as the same local day", () => {
    const ms = fromDateInput("2026-03-09");
    expect(ms).not.toBeNull();
    expect(toDateInput(ms!)).toBe("2026-03-09");
    expect(fromDateInput("2026-02-31")).toBeNull();
    expect(fromDateInput("")).toBeNull();
  });

  it("finds the show an episode belongs to", () => {
    expect(ownerIdOf("title:e127529:2:1")).toBe("title:t127529");
    expect(ownerIdOf("title:m603")).toBe("title:m603");
    expect(ownerIdOf("title:t1396")).toBe("title:t1396");
  });
});
