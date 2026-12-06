import { describe, expect, it } from "vitest";

import type { OrderEntry } from "../api/titles";
import { formatLabel, storyNumbers } from "./watchOrder";

const entry = (anilist: number, optional: boolean): OrderEntry => ({ anilist, name: `Entry ${anilist}`, format: "TV", year: 2020, optional, current: false, title: null });

describe("watch order", () => {
  it("numbers the main story and skips side stories", () => {
    expect(storyNumbers([entry(1, false), entry(2, true), entry(3, false)])).toEqual([1, null, 2]);
  });

  it("reads AniList's formats", () => {
    expect([formatLabel("TV"), formatLabel("OVA"), formatLabel("TV_SHORT"), formatLabel("CM"), formatLabel(null)]).toEqual(["TV", "OVA", "TV short", null, null]);
  });
});
