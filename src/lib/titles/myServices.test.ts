import { describe, expect, it } from "vitest";

import { mineFirst, parseServices } from "./myServices";

describe("my services", () => {
  it("reads only real provider ids", () => {
    expect(parseServices("")).toEqual([]);
    expect(parseServices("8, 337,x,-1,2.5")).toEqual([8, 337]);
  });

  it("puts the viewer's services first and keeps TMDB's order otherwise", () => {
    const list = [{ id: 1 }, { id: 8 }, { id: 2 }, { id: 337 }];
    expect(mineFirst(list, new Set([337, 8])).map((p) => p.id)).toEqual([8, 337, 1, 2]);
  });
});
