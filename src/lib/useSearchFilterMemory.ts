import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  DEFAULT_SEARCH_FILTER_STATE,
  SEARCH_TABS,
  availableWith,
  filtersInState,
  sameFilterState,
  withFilters,
  type SearchFilterState,
} from "./searchFilterState";
import { SETTINGS } from "./settings/schema";
import { useScrollPageToTop } from "./useScrollContainer";
import type { UseCombinedSearchReturn } from "./useCombinedSearch";
import { useShortsEnabled } from "./useShortsContent";
import { useMusicEnabled } from "./useMusicContent";
import { getSettingValue } from "../store/useAppSettingsStore";
import { useSearchHistoryStore } from "../store/useSearchHistoryStore";

export function currentFilterState(search: UseCombinedSearchReturn): SearchFilterState {
  return { category: search.filterType, sortBy: search.sortBy, filters: search.filters };
}

/** Keep the current filters when refining a query. Only an explicit tab preference overrides its tab. */
function newSearchFilters(current = DEFAULT_SEARCH_FILTER_STATE): SearchFilterState {
  const preferred = getSettingValue(SETTINGS.DEFAULT_SEARCH_TAB);
  const category = SEARCH_TABS.find((tab) => tab === preferred);
  if (!category || category === "all" || category === current.category) return current;
  return { ...current, category };
}

/** History entries take precedence over the preferred tab, including on the very first request. */
export function useInitialSearchFilters(): SearchFilterState {
  const location = useLocation();
  const shortsEnabled = useShortsEnabled();
  const musicEnabled = useMusicEnabled();
  const [initial] = useState(() =>
    availableWith(filtersInState(location.state) ?? newSearchFilters(), shortsEnabled, musicEnabled),
  );
  return initial;
}

/**
 * Ties the page's filters to the search history and to the page's history entry: running a past
 * search brings its filters back, Back to the page does too (#912), and any later change is kept
 * on both. A change shows its new results from the top. Returns the change handler for the filter
 * controls.
 */
export function useSearchFilterMemory(search: UseCombinedSearchReturn, query: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const shortsEnabled = useShortsEnabled();
  const musicEnabled = useMusicEnabled();
  const rememberFilters = useSearchHistoryStore((state) => state.rememberFilters);
  const scrollPageToTop = useScrollPageToTop();
  const { applyFilterState } = search;
  const latest = useRef(currentFilterState(search));
  latest.current = currentFilterState(search);

  useEffect(() => {
    const stored = filtersInState(location.state);
    if (!stored && !query) return;
    const next = availableWith(stored ?? newSearchFilters(latest.current), shortsEnabled, musicEnabled);
    if (next !== latest.current) applyFilterState(next);
    if (!stored) rememberFilters(query, next);
    // Once per navigation: a later change of the switch is handled below.
  }, [location.key]);

  useEffect(() => {
    const available = availableWith(latest.current, shortsEnabled, musicEnabled);
    if (available !== latest.current) applyFilterState(available);
  }, [shortsEnabled, musicEnabled, applyFilterState]);

  const { pathname, search: urlSearch, state } = location;
  return useCallback(
    (next: SearchFilterState) => {
      // The tabs stay on screen (#952), so a switch can come from far down the old results.
      if (!sameFilterState(next, latest.current)) scrollPageToTop();
      applyFilterState(next);
      rememberFilters(query, next);
      navigate({ pathname, search: urlSearch }, { replace: true, state: withFilters(state, next) });
    },
    [scrollPageToTop, applyFilterState, rememberFilters, query, navigate, pathname, urlSearch, state],
  );
}
