import { describe, expect, it } from "vitest";
import { episodeId, isNonYoutubeId, isTitleId, parseEpisodeId } from "./titleId";

describe("title ids", () => {
  it("tells titles and local files from YouTube ids", () => {
    expect(isTitleId("title:m603")).toBe(true);
    expect(isTitleId(episodeId(1399, 1, 2))).toBe(true);
    expect(episodeId(1399, 1, 2)).toBe("title:e1399:1:2");
    expect(isNonYoutubeId("local_0123456789abcdef")).toBe(true);
    expect(isNonYoutubeId("dQw4w9WgXcQ")).toBe(false);
    expect(isNonYoutubeId(null)).toBe(false);
  });

  it("reads an episode id back", () => {
    expect(parseEpisodeId("title:e1399:2:5")).toEqual({ show: 1399, season: 2, episode: 5 });
    expect(parseEpisodeId("title:m603")).toBeNull();
    expect(parseEpisodeId("title:e1:2")).toBeNull();
  });
});
