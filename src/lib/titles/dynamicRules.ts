import type { TitleFacts } from "../api/titleFacts";
import type { ListRules } from "../api/titleLists";
import type { BrowseFilters, LibraryEntry } from "../api/titles";
import { RUNTIMES, browseRequest, type BrowseState } from "./browseFilters";
import { NO_FILTERS } from "./useTitleSearch";

export const EMPTY_BROWSE_FILTERS: BrowseFilters = {
  genres: [],
  yearFrom: null,
  yearTo: null,
  minRating: null,
  minVotes: null,
  language: null,
  minRuntime: null,
  maxRuntime: null,
  sort: null,
};

export const NEW_RULES: ListRules = { scope: "tmdb", kind: null, filters: EMPTY_BROWSE_FILTERS, myServices: false, hideFinished: true };

/** The rules' filters as the See all filter bar holds them, so the same bar edits both. */
export function rulesBrowseState(filters: BrowseFilters): BrowseState {
  const runtime = RUNTIMES.find((r) => r.min === filters.minRuntime && r.max === filters.maxRuntime)?.id ?? null;
  return {
    filters: {
      ...NO_FILTERS,
      genres: filters.genres,
      yearFrom: filters.yearFrom,
      yearTo: filters.yearTo,
      minRating: filters.minRating,
      minVotes: filters.minVotes,
      language: filters.language,
    },
    runtime,
    sort: filters.sort,
  };
}

export function browseStateFilters(state: BrowseState): BrowseFilters {
  return browseRequest(state) ?? EMPTY_BROWSE_FILTERS;
}

/** Whether a library title belongs in an "Only my titles" dynamic list: any picked genre matches. Filters needing facts drop titles without them. */
export function fitsRules(entry: LibraryEntry, facts: TitleFacts | undefined, rules: ListRules, mine: ReadonlySet<number>): boolean {
  const f = rules.filters;
  if (rules.kind && entry.kind !== rules.kind) return false;
  if (rules.hideFinished && entry.status === "completed") return false;
  const year = entry.year ?? facts?.year ?? null;
  if ((f.yearFrom !== null || f.yearTo !== null) && (year === null || (f.yearFrom !== null && year < f.yearFrom) || (f.yearTo !== null && year > f.yearTo)))
    return false;
  const needsFacts =
    f.genres.length > 0 || f.minRating !== null || f.language !== null || f.minRuntime !== null || f.maxRuntime !== null || rules.myServices;
  if (!needsFacts) return true;
  if (!facts) return false;
  if (f.genres.length > 0 && !f.genres.some((g) => facts.genres.includes(g))) return false;
  if (f.minRating !== null && (facts.score ?? 0) < f.minRating) return false;
  if (f.language !== null && facts.language !== f.language) return false;
  if (f.minRuntime !== null && (facts.runtime === null || facts.runtime < f.minRuntime)) return false;
  if (f.maxRuntime !== null && (facts.runtime === null || facts.runtime > f.maxRuntime)) return false;
  if (rules.myServices && !facts.providers.some((id) => mine.has(id))) return false;
  return true;
}
