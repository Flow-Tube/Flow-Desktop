import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { DEFAULT_SEARCH_FILTER_STATE, availableWith, filtersInState, sameFilterState, withFilters, type SearchFilterState } from "./searchFilterState";
import { useScrollPageToTop } from "./useScrollContainer";
import type { UseCombinedSearchReturn } from "./useCombinedSearch";
import { useShortsEnabled } from "./useShortsContent";
import { useMusicEnabled } from "./useMusicContent";
import { useSearchHistoryStore } from "../store/useSearchHistoryStore";

export function currentFilterState(search: UseCombinedSearchReturn): SearchFilterState {
  return { category: search.filterType, sortBy: search.sortBy, filters: search.filters };
}

/** The tab and filters the page opens on: those kept with its history entry, if it has any. */
export function useInitialSearchFilters(): SearchFilterState {
  const location = useLocation();
  const shortsEnabled = useShortsEnabled();
  const musicEnabled = useMusicEnabled();
  const [initial] = useState(() =>
    availableWith(filtersInState(location.state) ?? DEFAULT_SEARCH_FILTER_STATE, shortsEnabled, musicEnabled),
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
    if (stored) applyFilterState(availableWith(stored, shortsEnabled, musicEnabled));
    else if (query) rememberFilters(query, latest.current);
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
