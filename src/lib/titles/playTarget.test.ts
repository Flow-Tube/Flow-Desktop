import { describe, expect, it } from "vitest";

import type { SeasonSummary, TitleProgress } from "../api/titles";
import { playTarget } from "./playTarget";

const season = (number: number, episodeCount: number): SeasonSummary => ({ number, name: "", episodeCount, airDate: null, poster: null });
const show = {
  tmdb: 127529,
  seasons: [season(0, 3), season(1, 8), season(2, 8)],
  nextEpisode: { season: 2, episode: 6, airDate: "2027-01-01" },
};
const row = (s: number, e: number, positionMs: number, updatedAt: number, watched = false): TitleProgress => ({
  rating: null,
  mediaId: `title:e127529:${s}:${e}`,
  season: s,
  episode: e,
  positionMs,
  durationMs: 3_000_000,
  watched,
  updatedAt,
});

describe("playTarget", () => {
  it("starts a show nobody has played at its first regular episode", () => {
    expect(playTarget(show, [])).toEqual({ mediaId: "title:e127529:1:1", season: 1, episode: 1, resume: false });
  });

  it("resumes the episode left part way", () => {
    expect(playTarget(show, [row(1, 8, 3_000_000, 1, true), row(2, 1, 1_500_000, 2)])).toMatchObject({ season: 2, episode: 1, resume: true });
  });

  it("goes on to the next season after a finished season, skipping episodes already watched", () => {
    expect(playTarget(show, [row(1, 8, 2_990_000, 5)])).toMatchObject({ season: 2, episode: 1, resume: false });
    expect(playTarget(show, [row(1, 3, 0, 5, true), row(1, 4, 0, 1, true)])).toMatchObject({ season: 1, episode: 5 });
  });

  it("falls back to the start when the next episode hasn't aired", () => {
    expect(playTarget(show, [row(2, 5, 0, 9, true)])).toMatchObject({ season: 1, episode: 1 });
  });

  it("ignores specials", () => {
    expect(playTarget(show, [{ ...row(0, 2, 600_000, 9), mediaId: "title:e127529:0:2" }])).toMatchObject({ season: 1, episode: 1 });
  });
});
