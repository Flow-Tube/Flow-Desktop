import { useMemo } from "react";
import { create } from "zustand";
import { deepFlowAllowsHistory } from "../lib/deepFlow";
import { SETTINGS } from "../lib/settings/schema";
import {
  isDefaultFilterState,
  sanitizeFilterState,
  type SearchFilterState,
} from "../lib/searchFilterState";
import { recapQueriesCleared, recapSearch } from "../lib/recap/recapQueue";
import { profileStorage } from "../lib/storage/profileStorage";
import { getSettingValue, useAppSettingsStore } from "./useAppSettingsStore";

const STORAGE_KEY = "flow_search_history";
/** Movies & TV searches, kept apart from YouTube's so neither list shows the other's. */
const TITLES_STORAGE_KEY = "flow_titles_search_history";
export const SEARCH_HISTORY_DEFAULT_LIMIT = 50;
/** The largest Max history size on offer. */
const SEARCH_HISTORY_STORED_LIMIT = 500;
const SEARCH_HISTORY_DEFAULT_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;

export interface SearchHistoryEntry {
  query: string;
  at: number;
  /** The filters last used with this search, so running it again finds the same results. */
  filters?: SearchFilterState;
}

function load(key: string): SearchHistoryEntry[] {
  try {
    const raw = profileStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is SearchHistoryEntry =>
        typeof entry?.query === "string" && entry.query.trim() !== "" && typeof entry?.at === "number")
      .map((entry) => ({ ...entry, filters: sanitizeFilterState(entry.filters) }))
      .slice(0, SEARCH_HISTORY_STORED_LIMIT);
  } catch {
    return [];
  }
}

function persist(key: string, entries: SearchHistoryEntry[]) {
  try {
    profileStorage.setItem(key, JSON.stringify(entries));
  } catch (error) {
    console.warn("Failed to save search history", error);
  }
}

const maxSize = (raw: string | undefined): number => {
  const size = Number(raw);
  return Number.isFinite(size) && size > 0 ? size : SEARCH_HISTORY_DEFAULT_LIMIT;
};

/** What the viewer's settings let the list show: nothing past its age or size. Pausing only stops new searches being kept. */
export function visibleSearchEntries(
  entries: SearchHistoryEntry[],
  values: Record<string, string | undefined>,
  now: number,
): SearchHistoryEntry[] {
  const days = Number(values[SETTINGS.SEARCH_HISTORY_RETENTION_DAYS] ?? SEARCH_HISTORY_DEFAULT_RETENTION_DAYS);
  const oldest = values[SETTINGS.AUTO_DELETE_SEARCH_HISTORY] === "true" && days > 0 ? now - days * DAY_MS : 0;
  return entries
    .filter((entry) => entry.at >= oldest)
    .slice(0, maxSize(values[SETTINGS.SEARCH_HISTORY_MAX_SIZE]));
}

const sameQuery = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

interface SearchHistoryState {
  entries: SearchHistoryEntry[];
  /** Newest first; a repeated query moves to the top. Skipped when saving searches is off, and in Deep Flow unless history is allowed there. */
  record: (query: string) => void;
  /** Keeps these filters on the search's entry; the default set clears them. No entry, no change. */
  rememberFilters: (query: string, filters: SearchFilterState) => void;
  filtersOf: (query: string) => SearchFilterState | undefined;
  remove: (query: string) => void;
  clear: () => void;
  /** Forgets what's past a new Max history size, so raising it again doesn't bring them back. */
  trimTo: (size: number) => void;
}

/**
 * One search history list in profile storage. Only YouTube's counts in Flow Recap: Movies & TV
 * searches stay out of Recap and out of YouTube's suggestions.
 */
const createSearchHistoryStore = (key: string, countsInRecap: boolean) => create<SearchHistoryState>((set, get) => ({
  entries: load(key),
  record: (query) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const saving = getSettingValue(SETTINGS.SEARCH_HISTORY_ENABLED) !== "false";
    // With search history off the search still counts, but its words aren't kept. Android's rule.
    if (countsInRecap) recapSearch(saving ? trimmed : null);
    if (!saving || !deepFlowAllowsHistory()) return;
    set((state) => {
      const earlier = state.entries.find((entry) => sameQuery(entry.query, trimmed));
      const entries = [
        { query: trimmed, at: Date.now(), filters: earlier?.filters },
        ...state.entries.filter((entry) => !sameQuery(entry.query, trimmed)),
      ].slice(0, maxSize(getSettingValue(SETTINGS.SEARCH_HISTORY_MAX_SIZE)));
      persist(key, entries);
      return { entries };
    });
  },
  rememberFilters: (query, filters) => set((state) => {
    if (!state.entries.some((entry) => sameQuery(entry.query, query))) return state;
    // All is an explicit choice when new searches start on another tab.
    const kept = isDefaultFilterState(filters) && getSettingValue(SETTINGS.DEFAULT_SEARCH_TAB) === "all" ? undefined : filters;
    const entries = state.entries.map((entry) => (sameQuery(entry.query, query) ? { ...entry, filters: kept } : entry));
    persist(key, entries);
    return { entries };
  }),
  filtersOf: (query) => get().entries.find((entry) => sameQuery(entry.query, query))?.filters,
  remove: (query) => set((state) => {
    const entries = state.entries.filter((entry) => !sameQuery(entry.query, query));
    persist(key, entries);
    return { entries };
  }),
  clear: () => {
    if (countsInRecap) recapQueriesCleared();
    persist(key, []);
    set({ entries: [] });
  },
  trimTo: (size) => set((state) => {
    if (state.entries.length <= size) return state;
    const entries = state.entries.slice(0, size);
    persist(key, entries);
    return { entries };
  }),
}));

export const useSearchHistoryStore = createSearchHistoryStore(STORAGE_KEY, true);
export const useTitleSearchHistoryStore = createSearchHistoryStore(TITLES_STORAGE_KEY, false);

/** The visible list of YouTube's searches, or of Movies & TV's with `titles`. */
export function useVisibleSearchHistory(titles = false): SearchHistoryEntry[] {
  const youtube = useSearchHistoryStore((state) => state.entries);
  const titleEntries = useTitleSearchHistoryStore((state) => state.entries);
  const entries = titles ? titleEntries : youtube;
  const values = useAppSettingsStore((state) => state.values);
  return useMemo(() => visibleSearchEntries(entries, values, Date.now()), [entries, values]);
}
