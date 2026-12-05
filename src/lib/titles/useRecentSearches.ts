import { useCallback, useEffect, useState } from "react";

import { recentSearches, type SearchReport } from "../api/mediaExt";

/** The last stream searches since Flow started, for the Diagnostics page; empty if unreadable. */
export function useRecentSearches(enabled: boolean): { searches: SearchReport[]; refresh: () => void } {
  const [searches, setSearches] = useState<SearchReport[]>([]);
  const refresh = useCallback(() => {
    if (!enabled) return;
    recentSearches().then(setSearches, () => setSearches([]));
  }, [enabled]);
  useEffect(refresh, [refresh]);
  return { searches, refresh };
}
