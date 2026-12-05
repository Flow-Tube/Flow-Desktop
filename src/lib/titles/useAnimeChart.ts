import { useCallback, useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import { getAnimeChart, type AnimeSeason, type SeasonChart } from "../api/titles";

export interface AnimeChart {
  chart: SeasonChart | null;
  error: BackendApiError | null;
  retry: () => void;
}

/** A season's chart (this season for null), growing as titles are matched; nothing is asked while `enabled` is false. */
export function useAnimeChart(season: AnimeSeason | null, year: number | null, enabled: boolean): AnimeChart {
  const [chart, setChart] = useState<SeasonChart | null>(null);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setChart(null);
    setError(null);
    getAnimeChart(season, year, (next) => {
      if (live) setChart(next);
    }).catch((caught) => {
      if (live) setError(normalizeBackendError(caught));
    });
    return () => {
      live = false;
    };
  }, [season, year, enabled, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { chart, error, retry };
}
