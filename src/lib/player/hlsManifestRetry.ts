/** Failures that leave hls.js without a playlist, where startLoad() has nothing to load. */
const MANIFEST_FAILURES = new Set(["manifestLoadError", "manifestLoadTimeOut", "manifestParsingError"]);

const RELOAD_DELAYS_MS = [1000, 2000, 4000];

/**
 * hls.js has already asked twice when it gives up. When that took this long the server can't be
 * reached, and asking again only puts off the next source and the error. An unreachable address can
 * fail in 4 to 5 s a time, well before the proxy's 10 s connect timeout; a refusal takes about 1 s.
 */
const SLOW_FAILURE_MS = 5_000;

export const isManifestFailure = (details: string): boolean => MANIFEST_FAILURES.has(details);

export interface ManifestFailure {
  /** Reloads already made for this playlist. */
  reloads: number;
  /** How long the failed load took. */
  elapsedMs: number;
  /** The HTTP status, when there was an answer. */
  status?: number;
}

/** How long to wait before loading the playlist again; null to move on to another source. */
export function manifestReloadDelay({ reloads, elapsedMs, status = 0 }: ManifestFailure): number | null {
  // A refused or expired link is refused again.
  const refused = status >= 400 && status < 500 && status !== 408 && status !== 429;
  if (refused || elapsedMs >= SLOW_FAILURE_MS) return null;
  return RELOAD_DELAYS_MS[reloads] ?? null;
}
