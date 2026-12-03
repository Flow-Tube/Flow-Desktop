import { describe, expect, it } from "vitest";

import type { SavedTitle } from "../api/titleDownloads";
import { nextSavedEpisode, savedEpisode, savedPlayRequest, savedSeasons } from "./savedTitles";

const saved = (over: Partial<SavedTitle>): SavedTitle => ({
  mediaId: "title:e2316:1:1",
  kind: "episode",
  tmdbId: 2316,
  season: 1,
  episode: 1,
  title: "The Office",
  episodeName: "Pilot",
  year: 2005,
  filePath: "/x.mp4",
  layout: "fragmented",
  container: "mp4",
  sizeBytes: 1,
  durationMs: 1,
  height: 1080,
  videoCodec: null,
  audioCodec: null,
  audioLang: null,
  subtitlesJson: "[]",
  source: "",
  detailsJson: JSON.stringify({ overview: "A crew films an office.", runtimeMin: 23, airDate: "2005-03-24", season: 1, episode: 1 }),
  createdAt: 0,
  posterUrl: null,
  stillUrl: "asset://still.jpg",
  available: true,
  ...over,
});

describe("saved titles", () => {
  it("draws an episode from what was kept with it", () => {
    expect(savedEpisode(saved({}))).toEqual({
      id: "title:e2316:1:1",
      number: 1,
      name: "Pilot",
      overview: "A crew films an office.",
      still: "asset://still.jpg",
      airDate: "2005-03-24",
      runtimeMin: 23,
    });
    expect(savedEpisode(saved({ detailsJson: "not json", episodeName: null })).overview).toBe("");
  });

  it("orders a show's episodes by season, then number", () => {
    const list = [saved({ mediaId: "b", season: 2, episode: 1 }), saved({ mediaId: "c", season: 1, episode: 3 }), saved({ mediaId: "a", season: 1, episode: 2 })];
    expect(savedSeasons(list).map((s) => [s.season, s.episodes.map((e) => e.mediaId)])).toEqual([
      [1, ["a", "c"]],
      [2, ["b"]],
    ]);
  });

  it("picks the first saved episode not watched yet", () => {
    const list = [saved({ mediaId: "s1e2", season: 1, episode: 2 }), saved({ mediaId: "s1e1", season: 1, episode: 1 })];
    expect(nextSavedEpisode(list, new Set(["s1e1"]))?.mediaId).toBe("s1e2");
    expect(nextSavedEpisode(list, new Set(["s1e1", "s1e2"]))?.mediaId).toBe("s1e1");
    expect(nextSavedEpisode([], new Set())).toBeNull();
  });

  it("plays a movie or an episode without asking TMDB", () => {
    expect(savedPlayRequest(saved({ kind: "movie", mediaId: "title:m603", tmdbId: 603, title: "The Matrix", year: 1999, season: null, episode: null }))).toEqual({
      mediaId: "title:m603",
      kind: "movie",
      tmdb: 603,
      title: "The Matrix",
      detail: "1999",
      episode: null,
    });
    const episode = savedPlayRequest(saved({}));
    expect(episode).toMatchObject({ kind: "tv", tmdb: 2316, episode: { season: 1, number: 1 } });
    expect(episode.detail).toContain("Pilot");
  });
});
