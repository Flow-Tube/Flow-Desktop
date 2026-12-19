import type { AdvancedFilters, SearchCategory, SearchSortBy } from "./useCombinedSearch";

/** Everything a search is narrowed by, kept with its history entry. */
export interface SearchFilterState {
  category: SearchCategory;
  sortBy: SearchSortBy;
  filters: AdvancedFilters;
}

export const DEFAULT_ADVANCED_FILTERS: AdvancedFilters = {
  uploadDate: "any",
  duration: "any",
  features: [],
  watchState: "any",
};

export const DEFAULT_SEARCH_FILTER_STATE: SearchFilterState = {
  category: "all",
  sortBy: "relevance",
  filters: DEFAULT_ADVANCED_FILTERS,
};

/** Whether two states narrow a search the same way; features match in any order. */
export function sameFilterState(a: SearchFilterState, b: SearchFilterState): boolean {
  return (
    a.category === b.category &&
    a.sortBy === b.sortBy &&
    a.filters.uploadDate === b.filters.uploadDate &&
    a.filters.duration === b.filters.duration &&
    a.filters.watchState === b.filters.watchState &&
    a.filters.features.length === b.filters.features.length &&
    a.filters.features.every((feature) => b.filters.features.includes(feature))
  );
}

export function isDefaultFilterState(state: SearchFilterState): boolean {
  return sameFilterState(state, DEFAULT_SEARCH_FILTER_STATE);
}

/** A stored entry from an older or newer build: what is missing takes its default. */
export function sanitizeFilterState(raw: unknown): SearchFilterState | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const stored = raw as { category?: SearchCategory; sortBy?: SearchSortBy; filters?: Partial<AdvancedFilters> & { contentType?: string } };
  // Builds before the Movies tab kept movies as a Type filter on Videos.
  const { contentType, ...filters } = stored.filters ?? {};
  const category = stored.category === "videos" && contentType === "movie" ? "movies" : stored.category;
  return {
    category: category ?? "all",
    sortBy: stored.sortBy ?? "relevance",
    filters: {
      ...DEFAULT_ADVANCED_FILTERS,
      ...filters,
      features: Array.isArray(filters.features) ? filters.features : [],
    },
  };
}

/** The filters kept in a search page's history entry: a past search run again, or ones picked there. */
export function filtersInState(state: unknown): SearchFilterState | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  return sanitizeFilterState((state as { searchFilters?: unknown }).searchFilters);
}

/** `state` with `filters` kept in it, so Back to the page brings them back (#912). */
export function withFilters(state: unknown, filters: SearchFilterState): Record<string, unknown> {
  const rest = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  return { ...rest, searchFilters: filters };
}

// Shorts second, as YouTube has it, so the tab people reach for most is never far.
export const YOUTUBE_TABS: SearchCategory[] = ["all", "shorts", "videos", "live", "movies", "playlists", "channels"];
export const MUSIC_TABS: SearchCategory[] = ["songs", "albums", "artists", "podcasts", "episodes"];
export const SEARCH_TABS = [...YOUTUBE_TABS, ...MUSIC_TABS];

/** Categories only YouTube Music answers. Playlists also has YouTube's playlists. */
export const MUSIC_ONLY_CATEGORIES: ReadonlySet<SearchCategory> = new Set(MUSIC_TABS);

export function isSearchTabEnabled(category: SearchCategory, shortsEnabled: boolean, musicEnabled: boolean): boolean {
  if (category === "shorts") return shortsEnabled;
  return musicEnabled || !MUSIC_ONLY_CATEGORIES.has(category);
}

/**
 * The stored filters this device can still run: a Shorts search falls back to All once Shorts are
 * hidden, and a music-only one once Show Music is off.
 */
export function availableWith(state: SearchFilterState, shortsEnabled: boolean, musicEnabled = true): SearchFilterState {
  return isSearchTabEnabled(state.category, shortsEnabled, musicEnabled) ? state : { ...state, category: "all" };
}

/** The tabs YouTube's video search answers, where the upload, length, feature and watched filters apply. */
export const VIDEO_FILTER_CATEGORIES: ReadonlySet<SearchCategory> = new Set(["videos", "shorts", "live", "movies"]);
