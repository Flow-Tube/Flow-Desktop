import { describe, expect, it } from "vitest";

import { applyTrackChange, untrackedEntry, type TrackableTitle } from "./tracker";

const matrix: TrackableTitle = { id: "title:m603", kind: "movie", tmdb: 603, title: "The Matrix", year: 1999, poster: null };

describe("applyTrackChange", () => {
  it("adds an untracked title as Plan to watch, or Completed when rated", () => {
    expect(applyTrackChange(null, matrix, { type: "notes", notes: " lobby " }, 5)).toMatchObject({ status: "plan", notes: "lobby" });
    expect(applyTrackChange(null, matrix, { type: "rating", rating: 8 }, 5)).toMatchObject({ status: "completed", rating: 8, finishedAt: 5 });
  });

  it("keeps when a title was started and finished", () => {
    const watching = applyTrackChange(untrackedEntry(matrix, 1), matrix, { type: "status", status: "watching" }, 2);
    expect(watching).toMatchObject({ status: "watching", startedAt: 2, finishedAt: null });
    const done = applyTrackChange(watching, matrix, { type: "status", status: "completed" }, 3);
    expect(done).toMatchObject({ startedAt: 2, finishedAt: 3 });
    expect(applyTrackChange(done, matrix, { type: "status", status: "paused" }, 4)).toMatchObject({ status: "paused", finishedAt: 3 });
  });

  it("bounds the rewatch count", () => {
    expect(applyTrackChange(null, matrix, { type: "rewatches", count: 5000 }, 1).rewatches).toBe(999);
    expect(applyTrackChange(null, matrix, { type: "rewatches", count: -2 }, 1).rewatches).toBe(0);
  });
});
