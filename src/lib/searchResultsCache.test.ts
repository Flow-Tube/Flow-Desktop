import { describe, expect, it } from "vitest";
import { recallSearch, rememberSearch, type CachedSearch } from "./searchResultsCache";
import type { CombinedSearchResults } from "./searchResults";

const search = (ytToken: string): CachedSearch => ({
  results: {} as CombinedSearchResults,
  ytToken,
  musicContinuation: null,
  hasNext: true,
  offeredFilters: null,
});

describe("searchResultsCache", () => {
  it("gives back what a search had loaded", () => {
    rememberSearch("lofi|videos", search("page-3"), 1_000);
    expect(recallSearch("lofi|videos", 2_000)?.ytToken).toBe("page-3");
  });

  it("forgets a search after half an hour", () => {
    rememberSearch("old", search("t"), 0);
    expect(recallSearch("old", 30 * 60_000 + 1)).toBeNull();
    expect(recallSearch("old", 0)).toBeNull();
  });

  it("keeps the eight most recent searches", () => {
    for (let index = 0; index < 9; index++) rememberSearch(`q${index}`, search(`t${index}`), 5_000);
    expect(recallSearch("q0", 5_000)).toBeNull();
    expect(recallSearch("q1", 5_000)?.ytToken).toBe("t1");
    expect(recallSearch("q8", 5_000)?.ytToken).toBe("t8");
  });

  it("counts a search loaded again as recent", () => {
    for (let index = 0; index < 8; index++) rememberSearch(`r${index}`, search("a"), 5_000);
    rememberSearch("r0", search("b"), 5_000);
    rememberSearch("r8", search("c"), 5_000);
    expect(recallSearch("r0", 5_000)?.ytToken).toBe("b");
    expect(recallSearch("r1", 5_000)).toBeNull();
  });
});
