import { describe, expect, it } from "vitest";

import type { ChartEntry } from "../api/titles";
import { formatOf, nextAiringLabel, readSeason, seasonLabel, stepSeason } from "./animeChart";

const entry = (over: Partial<ChartEntry>): ChartEntry => ({
  title: { id: "title:t1", kind: "tv", tmdb: 1, title: "A", originalTitle: "A", year: null, overview: "", poster: null, backdrop: null, rating: null },
  format: "TV",
  episodes: 12,
  nextEpisode: null,
  nextAt: null,
  studio: null,
  ...over,
});

describe("the seasonal anime chart", () => {
  it("steps through seasons across years", () => {
    expect(stepSeason("FALL", 2026, 1)).toEqual({ season: "WINTER", year: 2027 });
    expect(stepSeason("WINTER", 2027, -1)).toEqual({ season: "FALL", year: 2026 });
    expect(stepSeason("SPRING", 2027, 1)).toEqual({ season: "SUMMER", year: 2027 });
    expect(seasonLabel("WINTER", 2027)).toBe("Winter 2027");
  });

  it("groups formats and reads the season from the URL", () => {
    expect([entry({}), entry({ format: "TV_SHORT" }), entry({ format: "MOVIE" }), entry({ format: "ONA" }), entry({ format: null })].map(formatOf)).toEqual([
      "tv",
      "tv",
      "movie",
      "other",
      "other",
    ]);
    expect(readSeason(new URLSearchParams("season=FALL&year=2026"))).toEqual({ season: "FALL", year: 2026 });
    expect(readSeason(new URLSearchParams("season=AUTUMN&year=2026"))).toBeNull();
    expect(readSeason(new URLSearchParams(""))).toBeNull();
  });

  it("labels the next episode by weekday within the week and by date after", () => {
    const now = new Date(2026, 11, 2, 12).getTime();
    expect(nextAiringLabel(entry({}), now)).toBeNull();
    const soon = new Date(2026, 11, 5, 16).getTime();
    expect(nextAiringLabel(entry({ nextEpisode: 9, nextAt: soon }), now)).toBe(
      `E9 · ${new Date(soon).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`,
    );
    const later = new Date(2027, 0, 12, 16).getTime();
    expect(nextAiringLabel(entry({ nextEpisode: 1, nextAt: later }), now)).toBe(`E1 · ${new Date(later).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`);
  });
});
