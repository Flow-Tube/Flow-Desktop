import { useCallback, useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import { getAnimeRows, type AnimeRowsUpdate } from "../api/titles";

/** The last rows shown this session, so coming back to the page doesn't start empty. */
let remembered: AnimeRowsUpdate | null = null;

export interface AnimeRows {
  update: AnimeRowsUpdate | null;
  error: BackendApiError | null;
  retry: () => void;
}

/** AniList's anime rows, growing as each is matched; nothing is asked while `enabled` is false. */
export function useAnimeRows(enabled: boolean): AnimeRows {
  const [update, setUpdate] = useState<AnimeRowsUpdate | null>(remembered);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setError(null);
    getAnimeRows((next) => {
      if (!next.done && next.rows.length === 0) return;
      remembered = next;
      if (live) setUpdate(next);
    }).catch((caught) => {
      if (live) setError(normalizeBackendError(caught));
    });
    return () => {
      live = false;
    };
  }, [enabled, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { update, error, retry };
}
