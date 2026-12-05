import { useCallback, useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";

export interface TitleQuery<T> {
  data: T | null;
  error: BackendApiError | null;
  loading: boolean;
  reload: () => void;
}

// What this session already loaded, so going back to a page shows it at once.
const seen = new Map<string, unknown>();
const SEEN_LIMIT = 200;

/** Loads `key` with `load`; a `null` key loads nothing. */
export function useTitleQuery<T>(key: string | null, load: () => Promise<T>): TitleQuery<T> {
  const [state, setState] = useState<{ key: string | null; data: T | null; error: BackendApiError | null }>(() => ({
    key,
    data: key ? ((seen.get(key) as T | undefined) ?? null) : null,
    error: null,
  }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    let current = true;
    setState((previous) => ({ key, data: previous.key === key ? previous.data : ((seen.get(key) as T | undefined) ?? null), error: null }));
    load().then(
      (data) => {
        if (!current) return;
        if (seen.size >= SEEN_LIMIT) seen.clear();
        seen.set(key, data);
        setState({ key, data, error: null });
      },
      (error: unknown) => {
        if (current) setState((previous) => ({ ...previous, key, error: normalizeBackendError(error) }));
      },
    );
    return () => {
      current = false;
    };
    // `load` is rebuilt every render; the key names what it loads.
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const matches = state.key === key;
  return {
    data: matches ? state.data : null,
    error: matches ? state.error : null,
    loading: Boolean(key) && (!matches || (state.data === null && state.error === null)),
    reload,
  };
}
