import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADVANCED_FILTERS,
  DEFAULT_SEARCH_FILTER_STATE,
  availableWith,
  filtersInState,
  isDefaultFilterState,
  sameFilterState,
  sanitizeFilterState,
  withFilters,
  type SearchFilterState,
} from "./searchFilterState";

describe("search filter state", () => {
  it("knows the default apart from any narrowing", () => {
    expect(isDefaultFilterState(DEFAULT_SEARCH_FILTER_STATE)).toBe(true);
    expect(isDefaultFilterState({ ...DEFAULT_SEARCH_FILTER_STATE, category: "videos" })).toBe(false);
    expect(
      isDefaultFilterState({
        ...DEFAULT_SEARCH_FILTER_STATE,
        filters: { ...DEFAULT_SEARCH_FILTER_STATE.filters, watchState: "unwatched" },
      }),
    ).toBe(false);
  });

  it("compares two states field by field, features in any order", () => {
    const withFeatures = (features: SearchFilterState["filters"]["features"]): SearchFilterState => ({
      ...DEFAULT_SEARCH_FILTER_STATE,
      filters: { ...DEFAULT_SEARCH_FILTER_STATE.filters, features },
    });
    expect(sameFilterState(withFeatures(["hd", "4k"]), withFeatures(["4k", "hd"]))).toBe(true);
    expect(sameFilterState(withFeatures(["hd"]), withFeatures(["hd", "4k"]))).toBe(false);
    expect(sameFilterState(DEFAULT_SEARCH_FILTER_STATE, { ...DEFAULT_SEARCH_FILTER_STATE, category: "shorts" })).toBe(false);
    expect(sameFilterState(DEFAULT_SEARCH_FILTER_STATE, { ...DEFAULT_SEARCH_FILTER_STATE, sortBy: "views" })).toBe(false);
    expect(
      sameFilterState(DEFAULT_SEARCH_FILTER_STATE, {
        ...DEFAULT_SEARCH_FILTER_STATE,
        filters: { ...DEFAULT_SEARCH_FILTER_STATE.filters, duration: "long" },
      }),
    ).toBe(false);
  });

  it("fills in what an older stored entry lacks", () => {
    const state = sanitizeFilterState({ category: "videos", filters: { duration: "long" } });
    expect(state?.category).toBe("videos");
    expect(state?.filters.duration).toBe("long");
    expect(state?.filters.watchState).toBe("any");
    expect(state?.filters.features).toEqual([]);
    expect(sanitizeFilterState(null)).toBeUndefined();
  });

  it("opens an old Videos search filtered to movies on the Movies tab", () => {
    const state = sanitizeFilterState({ category: "videos", filters: { contentType: "movie", duration: "long" } });
    expect(state?.category).toBe("movies");
    expect(state?.filters).toEqual({ ...DEFAULT_SEARCH_FILTER_STATE.filters, duration: "long" });
    expect(sanitizeFilterState({ category: "videos", filters: { contentType: "video" } })?.category).toBe("videos");
  });

  it("drops a Shorts search only while Shorts are hidden", () => {
    const shorts = { ...DEFAULT_SEARCH_FILTER_STATE, category: "shorts" as const };
    expect(availableWith(shorts, false).category).toBe("all");
    expect(availableWith(shorts, true).category).toBe("shorts");
  });

  it("drops a music-only search while Show Music is off, and keeps Channels and Playlists", () => {
    for (const category of ["songs", "albums", "artists", "podcasts", "episodes"] as const) {
      expect(availableWith({ ...DEFAULT_SEARCH_FILTER_STATE, category }, true, false).category).toBe("all");
    }
    for (const category of ["channels", "playlists"] as const) {
      const state = { ...DEFAULT_SEARCH_FILTER_STATE, category };
      expect(availableWith(state, true, false)).toBe(state);
    }
    const songs = { ...DEFAULT_SEARCH_FILTER_STATE, category: "songs" as const };
    expect(availableWith(songs, true, true)).toBe(songs);
  });
});

describe("filtersInState and withFilters", () => {
  const videosThisWeek: SearchFilterState = {
    category: "videos",
    sortBy: "views",
    filters: { ...DEFAULT_ADVANCED_FILTERS, uploadDate: "week" },
  };

  it("keeps the filters with the entry's other state, so Back finds them", () => {
    const state = withFilters({ from: "history" }, videosThisWeek);
    expect(state).toEqual({ from: "history", searchFilters: videosThisWeek });
    expect(filtersInState(state)).toEqual(videosThisWeek);
  });

  it("finds nothing in an entry without filters", () => {
    expect(filtersInState(null)).toBeUndefined();
    expect(filtersInState({ railReturn: true })).toBeUndefined();
  });
});
