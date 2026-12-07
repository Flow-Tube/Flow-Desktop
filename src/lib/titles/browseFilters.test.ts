import { describe, expect, it } from "vitest";

import { browseParams, browseRequest, browseStateFrom } from "./browseFilters";

describe("See all filters in the address", () => {
  it("round-trips through the query string", () => {
    const state = browseStateFrom(new URLSearchParams("genre=28,12&from=2010&to=2019&score=7&lang=ja&runtime=long&sort=score"));
    expect(state.filters).toMatchObject({ genres: [28, 12], yearFrom: 2010, yearTo: 2019, minRating: 7, language: "ja" });
    expect(browseParams(state).toString()).toBe("genre=28%2C12&from=2010&to=2019&score=7&lang=ja&runtime=long&sort=score");
    expect(browseRequest(state)).toMatchObject({ minRuntime: 151, maxRuntime: null, sort: "score" });
  });

  it("drops what it doesn't know and asks for nothing when nothing is on", () => {
    const state = browseStateFrom(new URLSearchParams("genre=x,-3&lang=en%26x&runtime=huge&sort=loud&score=abc"));
    expect(state.filters.genres).toEqual([]);
    expect([state.filters.language, state.runtime, state.sort, state.filters.minRating]).toEqual([null, null, null, null]);
    expect(browseRequest(state)).toBeNull();
  });
});
