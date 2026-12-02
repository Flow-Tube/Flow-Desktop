import { describe, expect, it } from "vitest";

import type { ContinueItem, TitleSummary } from "../api/titles";
import { continueLine, progressPercent, seasonProgressLine, timeLeft } from "./continueCard";

const show: TitleSummary = { id: "title:t127529", kind: "tv", tmdb: 127529, title: "Bloodhounds", originalTitle: "사냥개들", year: 2023, overview: "", poster: null, backdrop: null, rating: null };
const item = (over: Partial<ContinueItem>): ContinueItem => ({
  mediaId: "title:e127529:2:1",
  title: show,
  season: 2,
  episode: 1,
  episodeName: "Episode 1",
  still: null,
  runtimeMin: 63,
  positionMs: 1_948_124,
  durationMs: 3_797_719,
  upNext: false,
  new: false,
  seasonProgress: null,
  updatedAt: 0,
  ...over,
});

describe("continue watching card", () => {
  it("names the episode and how much is left", () => {
    expect(continueLine(item({}))).toContain("S2 E1");
    expect(continueLine(item({}))).toContain("Episode 1");
    expect(continueLine(item({ episodeName: "The Reveal" }), true)).not.toContain("The Reveal");
    expect(continueLine(item({ episodeName: "The Reveal" }), true)).toContain("S2 E1");
    expect(timeLeft(item({}))).toBe("31 min left");
    expect(timeLeft(item({ positionMs: 0, durationMs: 7_200_000 }))).toBe("2 h 0 min left");
    expect(Math.round(progressPercent(item({})))).toBe(51);
  });

  it("says nothing about time for an episode not started", () => {
    expect(timeLeft(item({ positionMs: 0, durationMs: 0, upNext: true }))).toBeNull();
    expect(progressPercent(item({ durationMs: 0 }))).toBe(0);
  });

  it("gives a movie its year", () => {
    const movie = item({ season: null, episode: null, episodeName: null, title: { ...show, kind: "movie", year: 2024 } });
    expect(continueLine(movie)).toContain("2024");
  });

  it("says how far into the season an episode is", () => {
    expect(seasonProgressLine(item({ seasonProgress: { watched: 4, aired: 10 } }))).toBe("4 of 10 in season 2");
    expect(seasonProgressLine(item({ seasonProgress: null }))).toBeNull();
  });
});
