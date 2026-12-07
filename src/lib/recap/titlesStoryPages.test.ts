import { describe, expect, it } from "vitest";

import type { TitlesRecap, TitlesRanked } from "../api/titles";
import { animeCounts, titlesSceneArt, titlesScenes, titlesSceneStage, titlesStrip } from "./titlesStoryPages";

const row = (name: string, count = 1): TitlesRanked => ({ id: `title:m${name.length}`, name, image: null, count, value: null });

const quiet: TitlesRecap = {
  months: ["2026-11"],
  activity: { totalMs: 0, dayMs: {}, hourCounts: Array(24).fill(0), weekdayCounts: Array(7).fill(0), activeDays: 0, longestStreak: 0, busiestDay: null },
  previousTotalMs: null,
  movies: 0,
  episodes: 0,
  shows: 0,
  rewatches: 0,
  busiestMonth: null,
  genres: [],
  actors: [],
  directors: [],
  studios: [],
  topTitles: [],
  rewatched: [],
  finished: [],
  binge: null,
  first: null,
  last: null,
  averageRating: null,
  rated: 0,
  topRated: [],
  differed: [],
  feature: null,
  anime: null,
};

const full: TitlesRecap = {
  ...quiet,
  activity: { ...quiet.activity, totalMs: 600 * 60_000, hourCounts: [...Array(23).fill(0), 4], longestStreak: 3 },
  genres: [row("Drama"), row("Comedy")],
  actors: [row("A"), row("B"), row("C")],
  studios: [row("A24"), row("Pixar")],
  topTitles: [row("Arrival", 120)],
  rewatched: [row("Arrival")],
  binge: { show: row("Severance"), day: "2026-11-21", episodes: 4 },
  first: { title: row("Arrival"), at: 1, season: null, episode: null },
  last: { title: row("Severance"), at: 2, season: 1, episode: 4 },
  rated: 3,
  feature: { title: row("Arrival", 120), plays: 1, backdrop: null, director: "Denis Villeneuve" },
  anime: { totalMs: 60 * 60_000, episodes: 3, titles: [{ title: row("Frieren"), original: "葬送のフリーレン" }, { title: row("Mushishi"), original: null }] },
};

describe("titlesScenes", () => {
  it("keeps a quiet month to its opening and its card", () => {
    expect(titlesScenes(quiet)).toEqual(["opening", "wrap"]);
  });

  it("plays every scene the period earned, in order", () => {
    expect(titlesScenes(full)).toEqual([
      "opening",
      "feature",
      "binge",
      "genres",
      "starring",
      "studios",
      "showtimes",
      "anime",
      "animeTop",
      "days",
      "scenes",
      "encore",
      "critics",
      "wrap",
    ]);
  });

  it("leaves out a two-episode binge, a lone genre and a first watch that is also the last", () => {
    const scenes = titlesScenes({
      ...full,
      binge: { show: row("Severance"), day: "2026-11-21", episodes: 2 },
      genres: [row("Drama")],
      last: full.first,
    });
    expect(scenes).not.toContain("binge");
    expect(scenes).not.toContain("genres");
    expect(scenes).not.toContain("scenes");
  });
});

describe("animeCounts", () => {
  it("counts anime from a tenth of the time or six episodes", () => {
    const anime = (totalMs: number, episodes: number) => ({ ...full, anime: { ...full.anime!, totalMs, episodes } });
    expect(animeCounts(anime(60 * 60_000, 1))).toBe(true);
    expect(animeCounts(anime(30 * 60_000, 6))).toBe(true);
    expect(animeCounts(anime(30 * 60_000, 2))).toBe(false);
    expect(animeCounts(quiet)).toBe(false);
  });

  it("gives anime scenes their own stage", () => {
    expect(titlesSceneStage("animeTop")).toBe("anime");
    expect(titlesSceneStage("feature")).toBe("cinema");
  });
});

describe("titlesSceneArt", () => {
  it("lights the feature's scenes with its backdrop, else its poster", () => {
    const withBackdrop = { ...full, feature: { ...full.feature!, backdrop: "backdrop.jpg", title: { ...full.feature!.title, image: "poster.jpg" } } };
    expect(titlesSceneArt("opening", withBackdrop)).toBe("backdrop.jpg");
    expect(titlesSceneArt("wrap", { ...withBackdrop, feature: { ...withBackdrop.feature, backdrop: null } })).toBe("poster.jpg");
    expect(titlesSceneArt("genres", withBackdrop)).toBeNull();
    expect(titlesSceneArt("feature", quiet)).toBeNull();
  });
});

describe("titlesStrip", () => {
  const poster = (name: string, image: string | null) => ({ ...row(name), image });

  it("runs each poster once, from the most watched on", () => {
    const recap = { ...quiet, topTitles: [poster("A", "a.jpg"), poster("B", "b.jpg")], rewatched: [poster("A", "a.jpg")], finished: [poster("C", "c.jpg"), poster("D", null)] };
    expect(titlesStrip(recap)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
  });

  it("leaves the strip out with fewer than three posters", () => {
    expect(titlesStrip({ ...quiet, topTitles: [poster("A", "a.jpg"), poster("B", "b.jpg")] })).toEqual([]);
  });
});
