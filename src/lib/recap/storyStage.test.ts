import { describe, expect, it } from "vitest";

import { storyStage } from "./storyStage";

describe("storyStage", () => {
  it("puts music on the audio stage and what you watched on the broadcast stage", () => {
    expect(storyStage("topArtist")).toBe("audio");
    expect(storyStage("songs")).toBe("audio");
    expect(storyStage("topChannel")).toBe("broadcast");
    expect(storyStage("onRepeat")).toBe("broadcast");
  });

  it("keeps the pages about you, and the card, on today's recap ground", () => {
    for (const kind of ["intro", "clock", "formats", "summary"] as const) expect(storyStage(kind)).toBe("recap");
  });
});
