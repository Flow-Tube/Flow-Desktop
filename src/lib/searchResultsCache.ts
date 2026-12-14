import type { CombinedSearchResults } from "./searchResults";

/** What a search had loaded: its results and where its next page starts. */
export interface CachedSearch {
  results: CombinedSearchResults;
  ytToken: string | null;
  musicContinuation: string | null;
  hasNext: boolean;
  offeredFilters: string[] | null;
}

/** Enough for Back through a few searches; memory only, never written to disk. */
const LIMIT = 8;
const MAX_AGE_MS = 30 * 60_000;

const cache = new Map<string, CachedSearch & { at: number }>();

/** Keeps what `key` (a search's request key) has loaded, so Back to it shows the same list (#912). */
export function rememberSearch(key: string, search: CachedSearch, now = Date.now()): void {
  cache.delete(key);
  cache.set(key, { ...search, at: now });
  while (cache.size > LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function recallSearch(key: string, now = Date.now()): CachedSearch | null {
  const found = cache.get(key);
  if (!found) return null;
  if (now - found.at > MAX_AGE_MS) {
    cache.delete(key);
    return null;
  }
  const { at: _at, ...search } = found;
  return search;
}
