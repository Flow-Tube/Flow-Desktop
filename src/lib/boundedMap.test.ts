import { describe, expect, it } from "vitest";

import { BoundedMap } from "./boundedMap";

describe("BoundedMap", () => {
  it("drops the entry set longest ago once it is full", () => {
    const map = new BoundedMap<string, number>(2);
    map.set("a", 1).set("b", 2).set("a", 3).set("c", 4);
    expect([...map]).toEqual([["a", 3], ["c", 4]]);
  });

  it("keeps null and undefined as answers", () => {
    const map = new BoundedMap<string, string | null | undefined>(2);
    map.set("a", null).set("b", undefined);
    expect(map.has("a")).toBe(true);
    expect(map.has("b")).toBe(true);
  });
});
