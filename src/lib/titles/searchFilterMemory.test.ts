import { beforeEach, describe, expect, it } from "vitest";

import { rememberFilters, rememberedFilters } from "./searchFilterMemory";
import { NO_FILTERS } from "./useTitleSearch";

describe("search filter memory", () => {
  beforeEach(() => localStorage.clear());

  it("brings back each type's own filters", () => {
    rememberFilters({ ...NO_FILTERS, kind: "anime", formats: ["TV"] });
    rememberFilters({ ...NO_FILTERS, kind: "movie", minRating: 7 });
    expect(rememberedFilters("anime").formats).toEqual(["TV"]);
    expect(rememberedFilters("movie").minRating).toBe(7);
    expect(rememberedFilters("tv")).toEqual({ ...NO_FILTERS, kind: "tv" });
  });

  it("survives junk", () => {
    localStorage.setItem("flow_titles_search_filters", "{");
    expect(rememberedFilters("all").kind).toBe("all");
  });
});
