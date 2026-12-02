import { useCallback, useEffect, useRef, useState } from "react";

import { getTitleDiary, type DiaryEntry, type DiaryKind } from "../api/titleTracker";

const PAGE = 60;

export interface TitleDiary {
  entries: DiaryEntry[];
  /** The first page is on its way. */
  loading: boolean;
  loadingMore: boolean;
  failed: boolean;
  hasMore: boolean;
  loadMore: () => void;
  /** Reads it again from the top, after an edit. */
  reload: () => void;
}

/** The watch diary, newest first, a page at a time. */
export function useTitleDiary(kind: DiaryKind): TitleDiary {
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  // A newer read makes an older one's answer stale.
  const generation = useRef(0);

  const fetchPage = useCallback(
    async (offset: number) => {
      const current = ++generation.current;
      setFailed(false);
      if (offset === 0) setLoading(true);
      else setLoadingMore(true);
      try {
        const page = await getTitleDiary(kind, null, offset, PAGE);
        if (current !== generation.current) return;
        setEntries((previous) => (offset === 0 ? page : [...previous, ...page]));
        setHasMore(page.length === PAGE);
      } catch (error) {
        if (current !== generation.current) return;
        console.error("Failed to load the diary", error);
        setFailed(true);
      } finally {
        if (current === generation.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [kind],
  );

  useEffect(() => {
    setEntries([]);
    void fetchPage(0);
  }, [fetchPage]);

  return {
    entries,
    loading,
    loadingMore,
    failed,
    hasMore,
    loadMore: () => {
      if (!loadingMore) void fetchPage(entries.length);
    },
    reload: () => void fetchPage(0),
  };
}
