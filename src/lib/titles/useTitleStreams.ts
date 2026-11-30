import { useCallback, useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import { cancelResolve, resolveStreams, type ResolveUpdate } from "../api/mediaExt";
import type { SearchOptions } from "./useSearchOptions";

export interface TitleStreams {
  resolveId: string | null;
  update: ResolveUpdate | null;
  /** The search couldn't start at all (TMDB, the database). */
  error: BackendApiError | null;
  retry: () => void;
}

/** Follows the search for a movie's or episode's streams, and stops it when the caller goes. */
export function useTitleStreams(mediaId: string | null, options: SearchOptions): TitleStreams {
  const [resolveId, setResolveId] = useState<string | null>(null);
  const [update, setUpdate] = useState<ResolveUpdate | null>(null);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!mediaId) return;
    let live = true;
    let started: string | null = null;
    setResolveId(null);
    setUpdate(null);
    setError(null);
    resolveStreams(mediaId, options, (next) => {
      if (live) setUpdate(next);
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
  return { resolveId, update, error, retry };
}
