import { cancelResolve, resolveStreams, type ResolveUpdate } from "../api/mediaExt";
import { AUTOPLAY_GRACE_MS, dropWarmed, warmStreamAhead } from "./streamWarmup";
import type { SearchOptions } from "./useSearchOptions";

/** A search started ahead of Play is handed over only while its streams are this fresh. */
const FRESH_MS = 10 * 60_000;
/** How long a search let go stays up for grabs, for a caller that starts over at once. */
const GRACE_MS = 1_000;

export interface Prefetch {
  resolveId: string | null;
  update: ResolveUpdate | null;
  /** Gets every update after the hand-over. */
  listener: ((update: ResolveUpdate) => void) | null;
  /** Set when the search couldn't start; the taker starts its own. */
  failed: boolean;
  startedAt: number;
  /** When the first stream came in, which autoplay's wait counts from. */
  firstStreamAt: number | null;
  /** Whoever holds it now cancels it when done. */
  cancel: () => void;
}

const running = new Map<string, Prefetch>();
const keyOf = (mediaId: string, options: SearchOptions) => `${mediaId}|${JSON.stringify(options)}`;

/**
 * Starts looking for a movie's or episode's streams before Play, so they are there when it is
 * pressed. Returns a release that cancels the search unless Play took it over.
 */
export function prefetchStreams(mediaId: string, options: SearchOptions, startSec: number): () => void {
  const key = keyOf(mediaId, options);
  if (running.has(key)) return () => undefined;
  let cancelled = false;
  let warmTimer: number | undefined;
  // The stream autoplay would pick, opened and fetched ahead once the list has settled.
  const warmBest = () => {
    const best = entry.update?.streams[0];
    if (!cancelled && best && entry.update) void warmStreamAhead(entry.update.resolveId, best.id, startSec, options.maxHeight);
  };
  const entry: Prefetch = {
    resolveId: null,
    update: null,
    listener: null,
    failed: false,
    startedAt: Date.now(),
    firstStreamAt: null,
    cancel: () => {
      cancelled = true;
      window.clearTimeout(warmTimer);
      if (entry.resolveId) {
        void cancelResolve(entry.resolveId).catch(() => undefined);
        dropWarmed(entry.resolveId);
      }
    },
  };
  running.set(key, entry);
  resolveStreams(mediaId, options, (update) => {
    entry.update = update;
    if (entry.firstStreamAt === null && update.streams.length > 0) {
      entry.firstStreamAt = Date.now();
      warmTimer = window.setTimeout(warmBest, AUTOPLAY_GRACE_MS);
    }
    if (update.done) {
      window.clearTimeout(warmTimer);
      warmBest();
    }
    entry.listener?.(update);
  }).then(
    (id) => {
      entry.resolveId = id;
      if (cancelled) void cancelResolve(id).catch(() => undefined);
    },
    () => {
      entry.failed = true;
    },
  );
  return () => {
    if (running.get(key) !== entry) return;
    running.delete(key);
    entry.cancel();
  };
}

/** The search started ahead for this title and options, now the caller's to follow and cancel. */
export function takePrefetch(mediaId: string, options: SearchOptions): Prefetch | null {
  const key = keyOf(mediaId, options);
  const entry = running.get(key);
  if (!entry) return null;
  running.delete(key);
  if (entry.failed || Date.now() - entry.startedAt > FRESH_MS) {
    entry.cancel();
    return null;
  }
  return entry;
}

/**
 * Lets go of a search taken with `takePrefetch`. It stays up for grabs a moment, in case the same
 * caller starts over at once, and is cancelled after that.
 */
export function letGo(mediaId: string, options: SearchOptions, entry: Prefetch): void {
  const key = keyOf(mediaId, options);
  entry.listener = null;
  running.set(key, entry);
  window.setTimeout(() => {
    if (running.get(key) !== entry) return;
    running.delete(key);
    entry.cancel();
  }, GRACE_MS);
}
