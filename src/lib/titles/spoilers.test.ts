import { describe, expect, it } from "vitest";

import { spoilerHidden, visibleEpisodes } from "./spoilers";

describe("spoiler protection", () => {
  it("hides only unwatched episodes nobody asked to see, and only when it is on", () => {
    expect(spoilerHidden(true, false, false)).toBe(true);
    expect(spoilerHidden(true, true, false)).toBe(false);
    expect(spoilerHidden(true, false, true)).toBe(false);
    expect(spoilerHidden(false, false, false)).toBe(false);
  });

  it("keeps only unwatched episodes when watched ones are hidden", () => {
    const episodes = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(visibleEpisodes(episodes, new Set(["b"]), false)).toEqual(episodes);
    expect(visibleEpisodes(episodes, new Set(["b"]), true)).toEqual([{ id: "a" }, { id: "c" }]);
  });
});
