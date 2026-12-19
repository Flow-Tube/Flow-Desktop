import { normalizeBackendError } from "./api/errors";
import { getStreamInfo } from "./api/youtube";
import { streamClientFor } from "./player/streamClient";
import { SETTINGS } from "./settings/schema";
import { isNonYoutubeId } from "./titleId";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import type { StreamInfo } from "../types/video";

/**
 * One resolver for every playback surface — the watch page, the Shorts pager and
 * the prefetch fired when a video is opened.
 *
 * Two things make playback start sooner. Asking for a video that is already
 * being resolved joins that request instead of opening a second client ladder,
 * so a prefetch on click is free to the player that follows it. And a resolved
 * result stays reusable for a few minutes, so returning to a video the user just
 * left plays immediately.
 */

/** Resolved stream URLs and the backend proxy sessions backing them stay valid
 * for hours. A short window still keeps a reused answer from carrying links that
 * a network change has since made googlevideo refuse. */
const STREAM_INFO_TTL_MS = 4 * 60_000;

/** Nothing beyond the handful of videos around the current one is reopened. */
const MAX_CACHED_STREAMS = 12;

/** Prefetches are speculative, so they must never crowd out the resolve the user
 * is actually waiting on. */
const MAX_CONCURRENT_PREFETCH = 2;

type CacheEntry = { info: StreamInfo; resolvedAt: number };

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<StreamInfo>>();
/** Slots whose in-flight request is background work, which the backend holds
 * while YouTube blocks the network. */
const backgroundFlights = new Set<string>();

const prefetchQueue: { videoId: string; plainLinks: boolean }[] = [];
let activePrefetches = 0;

/** Where an answer is kept: by the client it was asked of first, so picking another client asks
 * again and a surface that needs plain links never gets a web client's answer. */
function slotOf(videoId: string, plainLinks: boolean): string {
  const chosen = useAppSettingsStore.getState().values[SETTINGS.STREAM_CLIENT];
  return `${streamClientFor(chosen, plainLinks)}:${videoId}`;
}

function readEntry(slot: string): CacheEntry | null {
  const entry = cache.get(slot);
  if (!entry) return null;
  if (Date.now() - entry.resolvedAt >= STREAM_INFO_TTL_MS) {
    cache.delete(slot);
    return null;
  }
  return entry;
}

function writeCache(slot: string, info: StreamInfo, resolvedAt = Date.now()) {
  cache.set(slot, { info, resolvedAt });
  for (const [key, entry] of cache) {
    if (Date.now() - entry.resolvedAt >= STREAM_INFO_TTL_MS) cache.delete(key);
  }
  while (cache.size > MAX_CACHED_STREAMS) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** The underlying request, shared by every caller asking for the same video. */
function requestStreamInfo(videoId: string, plainLinks: boolean, background = false): Promise<StreamInfo> {
  const slot = slotOf(videoId, plainLinks);
  const existing = inFlight.get(slot);
  if (existing) {
    if (background || !backgroundFlights.has(slot)) return existing;
    // A held background request never reached YouTube, so the viewer's own
    // request still asks once.
    return existing.catch((error: unknown) => {
      if (normalizeBackendError(error).kind !== "networkWall") throw error;
      return requestStreamInfo(videoId, plainLinks);
    });
  }

  const request = getStreamInfo(videoId, { background, plainLinks }).then((info) => {
    writeCache(slot, info);
    return info;
  });
  const tracked = request.finally(() => {
    if (inFlight.get(slot) !== tracked) return;
    inFlight.delete(slot);
    backgroundFlights.delete(slot);
  });
  inFlight.set(slot, tracked);
  if (background) backgroundFlights.add(slot);
  else backgroundFlights.delete(slot);
  return tracked;
}

export interface ResolveStreamOptions {
  /** Reject after this long. The request itself keeps running, so a late answer
   * still lands in the cache and a retry gets it for free. */
  timeoutMs?: number;
  /** Walk a fresh client ladder instead of reusing a cached response. */
  refresh?: boolean;
  /** Nobody waits on it yet, as with a hover preview: held while YouTube
   * blocks the network. */
  background?: boolean;
  /** The surface plays links it opens itself, as Shorts and hover previews do. The web clients
   * hand out none, so one the viewer picked is not asked. */
  plainLinks?: boolean;
}

export function resolveStreamInfo(
  videoId: string,
  { timeoutMs, refresh = false, background = false, plainLinks = false }: ResolveStreamOptions = {},
): Promise<StreamInfo> {
  if (refresh) invalidateStreamInfo(videoId);

  const slot = slotOf(videoId, plainLinks);
  const cached = refresh ? null : readEntry(slot) ?? (plainLinks ? null : readEntry(videoId));
  if (cached) return Promise.resolve(cached.info);

  const request = refresh
    ? getStreamInfo(videoId, { refresh: true, plainLinks }).then((info) => {
        writeCache(slot, info);
        return info;
      })
    : requestStreamInfo(videoId, plainLinks, background);
  if (!timeoutMs) return request;

  return Promise.race([
    request,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("stream resolve timed out")), timeoutMs),
    ),
  ]);
}

function isWarm(videoId: string, plainLinks: boolean): boolean {
  const slot = slotOf(videoId, plainLinks);
  return Boolean(readEntry(slot) ?? (plainLinks ? null : readEntry(videoId))) || inFlight.has(slot);
}

function drainPrefetchQueue() {
  while (activePrefetches < MAX_CONCURRENT_PREFETCH && prefetchQueue.length > 0) {
    const next = prefetchQueue.shift();
    if (!next || isWarm(next.videoId, next.plainLinks)) continue;
    activePrefetches += 1;
    void requestStreamInfo(next.videoId, next.plainLinks, true)
      .catch(() => {
        // A speculative resolve that fails costs nothing — the surface that
        // actually needs the video will resolve it again and report the error.
      })
      .finally(() => {
        activePrefetches -= 1;
        drainPrefetchQueue();
      });
  }
}

/**
 * Starts resolving [videoId] ahead of the surface that will play it.
 *
 * Safe to call on every open: an id already cached or already in flight is
 * dropped, and the player's own resolve joins whatever this started rather than
 * paying for a second one.
 */
export function prefetchStreamInfo(
  videoId: string | null | undefined,
  { plainLinks = false }: Pick<ResolveStreamOptions, "plainLinks"> = {},
) {
  if (isNonYoutubeId(videoId)) return;
  if (!videoId) return;
  if (isWarm(videoId, plainLinks)) return;
  if (prefetchQueue.some((queued) => queued.videoId === videoId && queued.plainLinks === plainLinks)) return;
  // Only the most recent intent is worth warming — an abandoned one would
  // compete for bandwidth with the video actually being opened.
  prefetchQueue.unshift({ videoId, plainLinks });
  if (prefetchQueue.length > MAX_CONCURRENT_PREFETCH * 2) prefetchQueue.length = MAX_CONCURRENT_PREFETCH * 2;
  drainPrefetchQueue();
}

/** The cached resolve for [videoId], with the age needed to hand it to another
 * window without resetting its TTL. */
export function readStreamInfoEntry(videoId: string): CacheEntry | null {
  return readEntry(slotOf(videoId, false)) ?? readEntry(videoId);
}

/**
 * Adopts a resolve performed by another window. The pop-out player runs in its
 * own JS context with a cold cache, and re-resolving would walk the whole client
 * ladder again for a stream the main window already holds. The original
 * `resolvedAt` travels with it so an inherited entry expires on schedule instead
 * of being revived. It is kept under the bare id, because this window may not have read the
 * chosen client yet.
 */
export function primeStreamInfo(videoId: string, info: StreamInfo, resolvedAt: number) {
  if (!Number.isFinite(resolvedAt)) return;
  if (Date.now() - resolvedAt >= STREAM_INFO_TTL_MS) return;
  writeCache(videoId, info, resolvedAt);
}

export function invalidateStreamInfo(videoId: string) {
  for (const slot of [videoId, slotOf(videoId, false), slotOf(videoId, true)]) {
    cache.delete(slot);
    inFlight.delete(slot);
  }
}

export function clearStreamInfoCache() {
  cache.clear();
  inFlight.clear();
  prefetchQueue.length = 0;
}
