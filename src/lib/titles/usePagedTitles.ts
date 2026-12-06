import { useCallback, useEffect, useRef, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import type { SearchPage, TitleSummary } from "../api/titles";

export interface PagedTitles<P extends SearchPage> {
  items: TitleSummary[];
  /** The last page that arrived. */
  last: P | null;
  loading: boolean;
  error: BackendApiError | null;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

/** The titles of `key`, page by page; a `null` key loads nothing. Titles already shown are skipped. */
export function usePagedTitles<P extends SearchPage>(key: string | null, load: (page: number) => Promise<P>): PagedTitles<P> {
  const [items, setItems] = useState<TitleSummary[]>([]);
  const [last, setLast] = useState<P | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<BackendApiError | null>(null);
  const generation = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const fetchPage = useCallback((next: number) => {
    const mine = ++generation.current;
    setLoading(true);
    setError(null);
    loadRef.current(next).then(
      (result) => {
        if (mine !== generation.current) return;
        setItems((previous) => {
          const merged = next === 1 ? [] : previous;
          const seen = new Set(merged.map((item) => item.id));
          return [...merged, ...result.items.filter((item) => !seen.has(item.id))];
        });
        setLast(result);
        setLoading(false);
      },
      (failure: unknown) => {
        if (mine !== generation.current) return;
        setError(normalizeBackendError(failure));
        setLoading(false);
      },
    );
  }, []);

  useEffect(() => {
    setItems([]);
    setLast(null);
    if (key) fetchPage(1);
    else generation.current++;
  }, [key, fetchPage]);

  const page = last?.page ?? 0;
  return {
    items,
    last,
    loading,
    error,
    hasMore: Boolean(key) && page > 0 && page < (last?.totalPages ?? 0),
    loadMore: () => {
      if (!loading && key) fetchPage(page + 1);
    },
    retry: () => {
      if (key) fetchPage(page + 1);
    },
  };
}
