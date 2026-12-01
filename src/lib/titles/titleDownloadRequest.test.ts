import { describe, expect, it } from "vitest";

import { defaultQuality, defaultSubtitleLangs, downloadRequest, episodeTarget } from "./titleDownloadRequest";

const search = { maxHeight: 1080, audio: "original" as const, maxSizeGb: 0, myLanguagesOnly: true, hevc: false, av1: false, ac3: false, eac3: false };

describe("title download requests", () => {
  it("keeps what an episode shows offline and the playing stream", () => {
    const target = episodeTarget(
      { title: "Severance", year: 2022, poster: "https://image.tmdb.org/t/p/w342/p.jpg" },
      1,
      { id: "title:e95396:1:3", number: 3, name: "In Perpetuity", overview: "Field trip.", still: null, airDate: "2022-02-25", runtimeMin: 60 },
      "S1 E3",
    );
    const request = downloadRequest({ ...target, pick: { resolveId: "r", streamId: 4 } }, { search, maxHeight: 720, folder: "" });
    expect(request.mediaId).toBe("title:e95396:1:3");
    expect(request.info.episodeName).toBe("In Perpetuity");
    expect(request.pick).toEqual({ resolveId: "r", streamId: 4 });
    expect(request.folder).toBeNull();
    expect(request.subtitleLangs).toBeNull();
  });

  it("starts on the tallest quality that fits", () => {
    expect(defaultQuality([270, 1080, 720], 720)).toBe(720);
    expect(defaultQuality([1080, 2160], 480)).toBe(1080);
    expect(defaultQuality([], 1080)).toBeNull();
  });

  it("saves the viewer's subtitles and English once", () => {
    expect(defaultSubtitleLangs("it-IT")).toEqual(["it", "en"]);
    expect(defaultSubtitleLangs("en")).toEqual(["en"]);
    expect(defaultSubtitleLangs(null)).toEqual(["en"]);
  });
});
