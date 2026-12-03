import { describe, expect, it } from "vitest";

import type { TitleFacts } from "../api/titleFacts";
import type { LibraryEntry } from "../api/titles";
import { EMPTY_BROWSE_FILTERS, NEW_RULES, browseStateFilters, fitsRules, rulesBrowseState } from "./dynamicRules";

const entry = (extra: Partial<LibraryEntry>): LibraryEntry =>
  ({ id: "title:m1", kind: "movie", tmdb: 1, title: "x", year: 1994, poster: null, addedAt: 0, status: "plan", rating: null, notes: null, rewatches: 0, startedAt: null, finishedAt: null, remind: null, updatedAt: 0, ...extra }) as LibraryEntry;
const facts: TitleFacts = { runtime: 95, genres: [878, 12], companies: [], language: "en", year: 1994, score: 7.6, providers: [8] };

describe("dynamic list rules", () => {
  it("keeps library titles that match, hiding finished ones when asked", () => {
    const rules = { ...NEW_RULES, scope: "mine" as const, filters: { ...EMPTY_BROWSE_FILTERS, genres: [878], yearFrom: 1990, yearTo: 1999, maxRuntime: 100 } };
    expect(fitsRules(entry({}), facts, rules, new Set())).toBe(true);
    expect(fitsRules(entry({ status: "completed" }), facts, rules, new Set())).toBe(false);
    expect(fitsRules(entry({ status: "completed" }), facts, { ...rules, hideFinished: false }, new Set())).toBe(true);
    expect(fitsRules(entry({ year: 2001 }), facts, rules, new Set())).toBe(false);
    expect(fitsRules(entry({}), undefined, rules, new Set()), "a genre needs facts").toBe(false);
    expect(fitsRules(entry({}), facts, { ...rules, myServices: true }, new Set([9]))).toBe(false);
    expect(fitsRules(entry({ kind: "tv" }), facts, { ...rules, kind: "movie" }, new Set())).toBe(false);
    expect(fitsRules(entry({}), facts, { ...rules, filters: { ...rules.filters, genres: [35, 878] } }, new Set()), "any picked genre matches").toBe(true);
  });

  it("goes through the See all filter bar's state and back", () => {
    const filters = { ...EMPTY_BROWSE_FILTERS, genres: [35], minRating: 7, minRuntime: 90, maxRuntime: 150 };
    expect(browseStateFilters(rulesBrowseState(filters))).toEqual(filters);
    expect(browseStateFilters(rulesBrowseState(EMPTY_BROWSE_FILTERS))).toEqual(EMPTY_BROWSE_FILTERS);
  });
});
