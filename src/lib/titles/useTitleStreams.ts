import { useCallback, useEffect, useMemo, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import { cancelResolve, resolveStreams, type ResolveUpdate } from "../api/mediaExt";
import { letGo, takePrefetch } from "./streamPrefetch";
import type { SearchOptions } from "./useSearchOptions";

export interface TitleStreams {
  resolveId: string | null;
  update: ResolveUpdate | null;
  /** The search couldn't start at all (TMDB, the database). */
  error: BackendApiError | null;
  /** When the first stream came in, counting a search the title's page started ahead. */
  firstStreamAt: number | null;
  retry: () => void;
}

/** Follows the search for a movie's or episode's streams, and stops it when the caller goes. */
export function useTitleStreams(mediaId: string | null, given: SearchOptions): TitleStreams {
  // A new object with the same values is the same search; starting over would ask every source again.
  const key = JSON.stringify(given);
  const options = useMemo(() => JSON.parse(key) as SearchOptions, [key]);
  const [resolveId, setResolveId] = useState<string | null>(null);
  const [update, setUpdate] = useState<ResolveUpdate | null>(null);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [firstStreamAt, setFirstStreamAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!mediaId) return;
    let live = true;
    let started: string | null = null;
    setResolveId(null);
    setUpdate(null);
    setError(null);
    setFirstStreamAt(null);
    const seen = (next: ResolveUpdate) => {
      if (next.streams.length > 0) setFirstStreamAt((at) => at ?? Date.now());
    };
    // A search the title's page started ahead is followed instead of starting another.
    const ahead = attempt === 0 ? takePrefetch(mediaId, options) : null;
    if (ahead) {
      setResolveId(ahead.resolveId);
      setUpdate(ahead.update);
      setFirstStreamAt(ahead.firstStreamAt);
      ahead.listener = (next) => {
        if (!live) return;
        setUpdate(next);
        setResolveId(next.resolveId);
        seen(next);
      };
      return () => {
        live = false;
        letGo(mediaId, options, ahead);
      };
    }
    resolveStreams(mediaId, options, (next) => {
      if (!live) return;
      setUpdate(next);
      seen(next);
    })
      .then((id) => {
        started = id;
        if (live) setResolveId(id);
        else void cancelResolve(id).catch(() => undefined);
      })
      .catch((caught) => {
        if (live) setError(normalizeBackendError(caught));
      });
    return () => {
      live = false;
      if (started) void cancelResolve(started).catch(() => undefined);
    };
  }, [mediaId, options, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { resolveId, update, error, firstStreamAt, retry };
}
