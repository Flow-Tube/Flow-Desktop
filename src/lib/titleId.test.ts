import { describe, expect, it } from "vitest";
import { episodeId, isNonYoutubeId, isTitleId } from "./titleId";

describe("title ids", () => {
  it("tells titles and local files from YouTube ids", () => {
    expect(isTitleId("title:m603")).toBe(true);
    expect(isTitleId(episodeId(1399, 1, 2))).toBe(true);
    expect(episodeId(1399, 1, 2)).toBe("title:e1399:1:2");
    expect(isNonYoutubeId("local_0123456789abcdef")).toBe(true);
    expect(isNonYoutubeId("dQw4w9WgXcQ")).toBe(false);
    expect(isNonYoutubeId(null)).toBe(false);
  });
});
