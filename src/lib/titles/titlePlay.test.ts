import { describe, expect, it } from "vitest";

import type { ContinueItem, TitleSummary } from "../api/titles";
import { moviePlay, showPlay, titlePlay } from "./titlePlay";

const show = { kind: "tv" as const, tmdb: 127529, title: "Bloodhounds", year: 2023, firstSeason: 1 };
const summary: TitleSummary = { id: "title:t127529", kind: "tv", tmdb: 127529, title: "Bloodhounds", originalTitle: "", year: 2023, overview: "", poster: null, backdrop: null, rating: null };
const item = (over: Partial<ContinueItem>): ContinueItem => ({
  mediaId: "title:e127529:2:1", title: summary, season: 2, episode: 1, episodeName: null, still: null, runtimeMin: null,
  positionMs: 1_948_124, durationMs: 3_797_719, upNext: false, new: false, seasonProgress: null, updatedAt: 0, ...over,
});

describe("titlePlay", () => {
  it("resumes the episode on the shelf", () => {
    const play = titlePlay(show, item({}))!;
    expect(play.label).toBe("Resume S2 E1");
    expect(play.request).toMatchObject({ mediaId: "title:e127529:2:1", episode: { season: 2, number: 1 } });
  });

  it("plays the next episode, or the first one when nothing was watched", () => {
    expect(titlePlay(show, item({ upNext: true, episode: 2, positionMs: 0, mediaId: "title:e127529:2:2" }))!.label).toBe("Play S2 E2");
    expect(titlePlay(show, undefined)!.request.mediaId).toBe("title:e127529:1:1");
    expect(titlePlay({ ...show, firstSeason: null }, undefined)).toBeNull();
  });

  it("plays or resumes a movie", () => {
    const movie = { kind: "movie" as const, tmdb: 603, title: "The Matrix", year: 1999, firstSeason: null };
    expect(titlePlay(movie, undefined)).toMatchObject({ label: "Play", request: { mediaId: "title:m603", episode: null } });
    expect(titlePlay(movie, item({ mediaId: "title:m603", season: null, episode: null }))!.label).toBe("Resume");
  });
});

describe("details page play", () => {
  it("resumes a movie left part way", () => {
    const row = { mediaId: "title:m603", season: null, episode: null, positionMs: 600_000, durationMs: 8_000_000, watched: false, updatedAt: 1, rating: null };
    expect(moviePlay({ tmdb: 603, title: "The Matrix", year: 1999 }, [row]).label).toBe("Resume");
    expect(moviePlay({ tmdb: 603, title: "The Matrix", year: 1999 }, undefined).label).toBe("Play");
  });

  it("plays a show's next episode by the play rule", () => {
    const seasons = [{ number: 1, name: "", episodeCount: 8, airDate: null, poster: null }];
    const row = { mediaId: "title:e1:1:3", season: 1, episode: 3, positionMs: 0, durationMs: 0, watched: true, updatedAt: 1, rating: null };
    const play = showPlay({ tmdb: 1, title: "Show", seasons, nextEpisode: null }, [row])!;
    expect(play.label).toBe("Play S1 E4");
    expect(play.request.episode).toEqual({ season: 1, number: 4 });
  });
});
