import type { BrowseFilters, BrowseSort, TitleSearchFilters } from "../api/titles";
import { getString, type StringKey } from "../i18n/index";
import { NO_FILTERS } from "./useTitleSearch";

export type RuntimeBucket = "short" | "medium" | "long";

export const RUNTIMES: Array<{ id: RuntimeBucket; label: StringKey; min: number | null; max: number | null }> = [
  { id: "short", label: "titles_runtime_short", min: null, max: 89 },
  { id: "medium", label: "titles_runtime_medium", min: 90, max: 150 },
  { id: "long", label: "titles_runtime_long", min: 151, max: null },
];

const SORTS: BrowseSort[] = ["popularity", "score", "newest"];

/** A See all page's filters as its address holds them. The shared title filters drive the chips. */
export interface BrowseState {
  filters: TitleSearchFilters;
  runtime: RuntimeBucket | null;
  sort: BrowseSort | null;
}

const int = (value: string | null): number | null => {
  const n = value === null ? NaN : Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

export function browseStateFrom(params: URLSearchParams): BrowseState {
  const language = params.get("lang");
  const runtime = params.get("runtime");
  const sort = params.get("sort");
  return {
    filters: {
      ...NO_FILTERS,
      genres: (params.get("genre") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0),
      yearFrom: int(params.get("from")),
      yearTo: int(params.get("to")),
      minRating: int(params.get("score")),
      minVotes: int(params.get("votes")),
      language: language && /^[a-z]{2,3}$/.test(language) ? language : null,
    },
    runtime: RUNTIMES.some((r) => r.id === runtime) ? (runtime as RuntimeBucket) : null,
    sort: SORTS.includes(sort as BrowseSort) ? (sort as BrowseSort) : null,
  };
}

export function browseParams(state: BrowseState): URLSearchParams {
  const { filters } = state;
  const params = new URLSearchParams();
  const put = (name: string, value: string | number | null) => {
    if (value !== null && value !== "") params.set(name, String(value));
  };
  put("genre", filters.genres.join(","));
  put("from", filters.yearFrom);
  put("to", filters.yearTo);
  put("score", filters.minRating);
  put("votes", filters.minVotes);
  put("lang", filters.language);
  put("runtime", state.runtime);
  put("sort", state.sort);
  return params;
}

/** What the backend takes; `null` when nothing is on, so the list loads as the row has it. */
export function browseRequest(state: BrowseState): BrowseFilters | null {
  const { filters } = state;
  const runtime = RUNTIMES.find((r) => r.id === state.runtime);
  const request: BrowseFilters = {
    genres: filters.genres,
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
    minRating: filters.minRating,
    minVotes: filters.minVotes,
    language: filters.language,
    minRuntime: runtime?.min ?? null,
    maxRuntime: runtime?.max ?? null,
    sort: state.sort,
  };
  const on = request.genres.length > 0 || Object.entries(request).some(([key, value]) => key !== "genres" && value !== null);
  return on ? request : null;
}

export function runtimeLabel(id: RuntimeBucket): string {
  return getString(RUNTIMES.find((r) => r.id === id)!.label);
}
