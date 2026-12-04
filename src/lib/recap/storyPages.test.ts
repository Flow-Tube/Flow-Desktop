import { describe, expect, it } from "vitest";

import type { RecapSummary } from "../api/recap";
import { advanceStory, hasFinished, STORY_PAGE_MS, storyPageAt, storyPageMs } from "./storyClock";
import { storyPages } from "./storyPages";

const item = (name: string, count = 1) => ({ id: name, name, count, durationMs: 0, detail: "", imageUrl: "", kind: "OTHER" as const });

function summary(overrides: Partial<{ video: object; music: object; combined: object; insights: string[] }> = {}): RecapSummary {
  return {
    video: {
      topChannels: [],
      topVideos: [],
      topTopics: [],
      discoveredChannels: [],
      dislikes: [],
      skippedVideos: [],
      formatMs: {},
      sponsorSavedMs: 0,
      topQueries: [],
      actions: {},
      ...overrides.video,
    },
    music: {
      plays: 0,
      topArtists: [],
      topTracks: [],
      discoveredArtists: [],
      skippedTracks: [],
      activity: { totalMs: 0 },
      ...overrides.music,
    },
    combined: { hourCounts: [0], longestStreak: 0, ...overrides.combined },
    insights: overrides.insights ?? [],
  } as unknown as RecapSummary;
}

const kinds = (s: RecapSummary) => storyPages(s).map((page) => page.kind);

describe("storyPages", () => {
  it("is an intro and a summary when the period earned nothing else", () => {
    expect(kinds(summary())).toEqual(["intro", "summary"]);
  });

  it("adds each page only when its data is there", () => {
    expect(kinds(summary({ video: { topVideos: [item("once")] } }))).toEqual(["intro", "summary"]);
    expect(kinds(summary({ video: { topVideos: [item("twice", 2)] } }))).toContain("onRepeat");
    expect(kinds(summary({ combined: { hourCounts: [0], longestStreak: 1 } }))).not.toContain("week");
    expect(kinds(summary({ combined: { hourCounts: [1], longestStreak: 2 } }))).toEqual(["intro", "clock", "week", "summary"]);
    expect(kinds(summary({ video: { sponsorSavedMs: 5 } }))).toContain("sponsor");
  });

  it("gives the top artist their share of the plays and the channel its runners-up", () => {
    const pages = storyPages(
      summary({
        video: { topChannels: [1, 2, 3, 4, 5, 6].map((n) => item(`c${n}`)) },
        music: { plays: 8, topArtists: [item("a", 2)] },
      }),
    );
    const channel = pages.find((page) => page.kind === "topChannel");
    expect(channel?.kind === "topChannel" && channel.runnersUp).toHaveLength(4);
    const artist = pages.find((page) => page.kind === "topArtist");
    expect(artist?.kind === "topArtist" && artist.sharePercent).toBe(25);
  });

  it("tells searches, what was kept and the insights past the first only when there are some", () => {
    expect(kinds(summary({ video: { actions: { SEARCH: 3 } } }))).not.toContain("searches");
    const searches = storyPages(summary({ video: { topQueries: [item("q", 2)], actions: { SEARCH: 9 } } })).find((page) => page.kind === "searches");
    expect(searches?.kind === "searches" && searches.total).toBe(9);
    expect(kinds(summary({ video: { actions: { NOT_INTERESTED: 2 } } }))).not.toContain("kept");
    expect(kinds(summary({ video: { actions: { DOWNLOAD: 1 } } }))).toContain("kept");
    expect(kinds(summary({ insights: ["NIGHT_OWL"] }))).not.toContain("standout");
    expect(kinds(summary({ insights: ["NIGHT_OWL", "EXPLORER"] }))).toContain("standout");
  });

  it("mixes video and music in one order and ends on what stood out, then the card", () => {
    const full = summary({
      video: {
        topChannels: [item("c")],
        topQueries: [item("q")],
        actions: { LIKE: 1 },
        formatMs: { LONG: 1 },
        sponsorSavedMs: 5,
      },
      music: { plays: 2, topArtists: [item("a")], topTracks: [item("t1"), item("t2")], activity: { totalMs: 1 } },
      combined: { hourCounts: [1], longestStreak: 3 },
      insights: ["NIGHT_OWL", "EXPLORER"],
    });
    expect(kinds(full)).toEqual([
      "intro",
      "topChannel",
      "searches",
      "topArtist",
      "songs",
      "clock",
      "week",
      "formats",
      "kept",
      "sponsor",
      "standout",
      "summary",
    ]);
  });

  it("counts music as a format next to video", () => {
    expect(kinds(summary({ video: { formatMs: { LONG: 1 } } }))).not.toContain("formats");
    expect(kinds(summary({ video: { formatMs: { LONG: 1 } }, music: { activity: { totalMs: 1 } } }))).toContain("formats");
  });
});

describe("advanceStory", () => {
  const durations = [STORY_PAGE_MS, STORY_PAGE_MS, STORY_PAGE_MS];

  it("moves to the next page when one runs out", () => {
    let position = { page: 0, elapsedMs: STORY_PAGE_MS - 10 };
    position = advanceStory(position, 5, durations);
    expect(position).toEqual({ page: 0, elapsedMs: STORY_PAGE_MS - 5 });
    expect(advanceStory(position, 5, durations)).toEqual({ page: 1, elapsedMs: 0 });
  });

  it("waits on the last page, and only then counts as finished", () => {
    const end = advanceStory({ page: 2, elapsedMs: STORY_PAGE_MS - 1 }, 16, durations);
    expect(end).toEqual({ page: 2, elapsedMs: STORY_PAGE_MS });
    expect(hasFinished(end, durations)).toBe(true);
    expect(hasFinished({ page: 2, elapsedMs: 10 }, durations)).toBe(false);
    expect(hasFinished({ page: 0, elapsedMs: STORY_PAGE_MS }, durations)).toBe(false);
  });

  it("doesn't count time away as time on the page", () => {
    expect(advanceStory({ page: 0, elapsedMs: 0 }, 60_000, durations).page).toBe(0);
  });

  it("gives a page with a list longer to read", () => {
    expect(storyPageMs("songs")).toBeGreaterThan(storyPageMs("intro"));
    const lists = [storyPageMs("songs"), STORY_PAGE_MS];
    expect(advanceStory({ page: 0, elapsedMs: STORY_PAGE_MS }, 16, lists).page).toBe(0);
  });
});

describe("storyPageAt", () => {
  it("stays inside the story", () => {
    expect(storyPageAt(-1, 3).page).toBe(0);
    expect(storyPageAt(9, 3).page).toBe(2);
  });
});
