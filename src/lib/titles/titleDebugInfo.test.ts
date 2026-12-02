import { describe, expect, it } from "vitest";

import { titleDebugInfo } from "./titleDebugInfo";

describe("titleDebugInfo", () => {
  it("describes what plays without any stream address", () => {
    const text = titleDebugInfo({
      title: "Goblin Slayer",
      detail: "S1 E2",
      mediaId: "title:e82591:1:2",
      source: "Anikoto HD-1 (SUB)",
      speed: 1.5,
      video: { currentTime: 75, duration: 1440, readyState: 4, networkState: 2, videoWidth: 1920, videoHeight: 1080 },
    });
    const info = JSON.parse(text);
    expect(info).toMatchObject({ title: "Goblin Slayer", currentTime: "1:15", duration: "24:00", playbackRate: 1.5, resolution: "1920x1080" });
    expect(text).not.toMatch(/https?:|\/mext\//);
  });

  it("copies what it can before the video exists", () => {
    const info = JSON.parse(titleDebugInfo({ title: "Dune", detail: null, mediaId: "title:m438631", source: "Saved", speed: 1, video: null }));
    expect(info).toMatchObject({ currentTime: "0:00", duration: "0:00", resolution: null });
  });
});
