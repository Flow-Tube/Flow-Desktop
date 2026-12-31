import { describe, expect, it, vi } from "vitest";

vi.mock("../i18n/index", () => ({
  getString: (key: string) => key,
}));

import {
  parseFreeTubeWatchHistory,
  parseHtmlWatchHistory,
  parseJsonSubscriptions,
  parseJsonWatchHistory,
} from "./legacyImportParsers";

describe("legacyImportParsers", () => {
  describe("parseJsonSubscriptions", () => {
    it("parses NewPipe/LibreTube exports, strips query/fragment from URLs, and deduplicates", () => {
      const result = parseJsonSubscriptions({
        subscriptions: [
          { url: "https://www.youtube.com/channel/UC12345678901234567890#about", name: "  Channel One  " },
          { url: "https://www.youtube.com/@fireship?sub_confirmation=1", name: "Fireship" },
          { channelId: "UC12345678901234567890", channelName: "Duplicate Channel One" },
          { channelId: 12345, name: "Numeric ID should not throw" },
          null,
        ],
      });
      expect(result).toEqual([
        { id: "UC12345678901234567890", name: "Channel One" },
        { id: "fireship", name: "Fireship" },
      ]);
    });

    it("falls back to recursive UC-id extraction on nested objects and handles cycles safely", () => {
      const nested: Record<string, unknown> = {
        group: [{ id: "UC_nested_123456789012", title: "Nested Creator" }],
      };
      nested.self = nested;
      expect(parseJsonSubscriptions(nested)).toEqual([
        { id: "UC_nested_123456789012", name: "Nested Creator" },
      ]);
    });
  });

  describe("parseJsonWatchHistory", () => {
    it("parses standard and Shorts URLs, strips query/fragment, and skips null/malformed entries", () => {
      const result = parseJsonWatchHistory([
        null,
        42,
        { titleUrl: 12345, title: "Bad URL type" },
        {
          title: "Watched Rust in 100 Seconds",
          titleUrl: "https://www.youtube.com/watch?v=5C_HPTJg5ek&t=10s",
          subtitles: [{ name: "Fireship" }],
          time: "2026-12-01T10:00:00.000Z",
        },
        {
          title: "Watched Quick Short",
          titleUrl: "https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share#top",
          time: "2026-12-02T10:00:00.000Z",
        },
        { titleUrl: "https://www.youtube.com/watch?v=short", title: "Too short ID" },
      ]);
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        videoId: "5C_HPTJg5ek",
        title: "Rust in 100 Seconds",
        channelName: "Fireship",
        watchDate: "2026-12-01T10:00:00.000Z",
      });
      expect(result[1]).toMatchObject({
        videoId: "dQw4w9WgXcQ",
        title: "Quick Short",
        channelName: "YouTube Creator",
      });
    });

    it("returns empty array for non-array inputs", () => {
      expect(parseJsonWatchHistory(null)).toEqual([]);
      expect(parseJsonWatchHistory({})).toEqual([]);
    });
  });

  describe("parseFreeTubeWatchHistory", () => {
    it("parses NDJSON lines, preserves records with invalid timeWatched, and skips malformed JSON", () => {
      const ndjson = [
        JSON.stringify({
          videoId: "dQw4w9WgXcQ",
          title: "Valid Entry",
          author: "Rick",
          timeWatched: 1735600000000,
          lengthSeconds: 200,
          watchProgress: 0.5,
        }),
        JSON.stringify({
          videoId: "abc123def45",
          title: "Bad Timestamp Entry",
          timeWatched: "not-a-valid-date",
          lengthSeconds: 100,
        }),
        "not json at all",
        "null",
        JSON.stringify({ videoId: "" }),
      ].join("\n");

      const result = parseFreeTubeWatchHistory(ndjson);
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        videoId: "dQw4w9WgXcQ",
        title: "Valid Entry",
        channelName: "Rick",
        watchDurationSeconds: 100,
        totalDurationSeconds: 200,
      });
      expect(result[1]).toMatchObject({
        videoId: "abc123def45",
        title: "Bad Timestamp Entry",
        channelName: "settings_creator",
        totalDurationSeconds: 100,
      });
      expect(Number.isNaN(Date.parse(result[1]!.watchDate))).toBe(false);
    });
  });

  describe("parseHtmlWatchHistory", () => {
    it("matches videos with nearby channel links and falls back when channel link is far or absent", () => {
      const html =
        '<a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Song Title</a>' +
        '<a href="https://www.youtube.com/channel/UC12345">Official Artist</a>' +
        '<a href="https://www.youtube.com/watch?v=abc123def45">Orphan Video</a>';
      const result = parseHtmlWatchHistory(html);
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({ videoId: "dQw4w9WgXcQ", title: "Song Title", channelName: "Official Artist" });
      expect(result[1]).toMatchObject({ videoId: "abc123def45", title: "Orphan Video", channelName: "YouTube Creator" });
    });
  });
});
