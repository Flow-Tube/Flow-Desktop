import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SearchFilterState } from './searchFilterState';
import { useSearchHistoryStore } from '../store/useSearchHistoryStore';
import { useUiStore } from '../store/useUiStore';
import { clipSearchQuery } from './searchQuery';

/**
 * Runs a search: saves it to history and opens its results, with the filters it last used.
 * `scope` "titles" opens the Movies & TV results instead of YouTube's.
 */
export function useRunSearch() {
  const navigate = useNavigate();
  const record = useSearchHistoryStore((s) => s.record);
  const setSearchQuery = useUiStore((s) => s.setSearchQuery);
  return useCallback(
    (text: string, searchFilters?: SearchFilterState, scope?: 'titles') => {
      const query = clipSearchQuery(text);
      record(query);
      setSearchQuery(query);
      const where = scope ? `&scope=${scope}` : '';
      navigate(`/search?q=${encodeURIComponent(query)}${where}`, searchFilters ? { state: { searchFilters } } : undefined);
    },
    [navigate, record, setSearchQuery],
  );
}
