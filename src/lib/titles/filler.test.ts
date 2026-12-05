import { describe, expect, it } from "vitest";

import { hasFiller, withoutFiller } from "./filler";

const episodes = [{ id: "e1" }, { id: "e2" }, { id: "e3" }];

describe("withoutFiller", () => {
  it("drops filler only while hiding it", () => {
    const flags = { e2: "filler", e3: "recap" } as const;
    expect(withoutFiller(episodes, flags, true).map((e) => e.id)).toEqual(["e1", "e3"]);
    expect(withoutFiller(episodes, flags, false)).toBe(episodes);
  });

  it("keeps the same list when nothing is filler", () => {
    expect(withoutFiller(episodes, { e3: "recap" }, true)).toBe(episodes);
    expect(hasFiller({ e3: "recap" })).toBe(false);
    expect(hasFiller({ e1: "filler" })).toBe(true);
  });
});
