import { describe, expect, it } from "vitest";

import { subtitlesByDefault } from "./useSubtitlesByDefault";

describe("subtitlesByDefault", () => {
  it("stays off for both players while Closed captions is off", () => {
    const values = { subtitles_enabled: "false", subtitles_videos_enabled: "true", subtitles_shorts_enabled: "true" };
    expect(subtitlesByDefault(values, "video")).toBe(false);
    expect(subtitlesByDefault(values, "shorts")).toBe(false);
  });

  it("follows each player's own switch while Closed captions is on", () => {
    const values = { subtitles_enabled: "true", subtitles_videos_enabled: "true", subtitles_shorts_enabled: "false" };
    expect(subtitlesByDefault(values, "video")).toBe(true);
    expect(subtitlesByDefault(values, "shorts")).toBe(false);
  });

  it("reads a switch that was never stored as on, so updating changes nothing", () => {
    expect(subtitlesByDefault({ subtitles_enabled: "true" }, "video")).toBe(true);
    expect(subtitlesByDefault({ subtitles_enabled: "true" }, "shorts")).toBe(true);
  });
});
