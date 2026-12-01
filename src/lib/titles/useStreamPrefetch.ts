import { useEffect } from "react";

import { useTitleWatchStore } from "../../store/useTitleWatchStore";
import { prefetchStreams } from "./streamPrefetch";
import { useSearchOptions } from "./useSearchOptions";

/** How long a title's page is open before its streams are looked for. */
const DWELL_MS = 2_000;

/**
 * Starts looking for what Play would open once the page has been open a moment, so Play finds
 * streams waiting; leaving the page first cancels the search.
 */
export function useStreamPrefetch(mediaId: string | null, startSec: number): void {
  const options = useSearchOptions();
  useEffect(() => {
    if (!mediaId) return;
    let release: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      // Something already playing or being looked for has its own search. Read here rather than
      // as a dependency: Play must find the search still running when it takes it over.
      if (useTitleWatchStore.getState().request) return;
      release = prefetchStreams(mediaId, options, startSec);
    }, DWELL_MS);
    return () => {
      window.clearTimeout(timer);
      release?.();
    };
    // The start position is read when the search starts; a later save doesn't start another.
  }, [mediaId, options]);
}
