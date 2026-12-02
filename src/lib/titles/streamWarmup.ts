import { closeStream, openResolvedStream, warmStream, type OpenedStream, type RankedStream, type WarmPace } from "../api/mediaExt";
import { knownBandwidth } from "./bandwidth";

/** How long autoplay waits after the first stream for slower, possibly better, sources. */
export const AUTOPLAY_GRACE_MS = 4_000;
/** Matches autoplay warms in turn, looking for one that downloads as fast as it plays. */
const AUTOPLAY_TRIES = 3;

interface Warmed {
  resolveId: string;
  opened: Promise<OpenedStream>;
  /** How its first segments arrived; `null` when there was nothing to time. */
  pace: Promise<WarmPace | null>;
}

const warmed = new Map<string, Warmed>();
const keyOf = (resolveId: string, streamId: number) => `${resolveId}:${streamId}`;

/**
 * Opens a found stream before Play and has the backend fetch its first seconds from `startSec`,
 * so the player starts on data already here. Play takes it with `takeWarmed`. Resolves with how
 * the fetch kept up, once it is in or has taken longer than it plays.
 */
export function warmStreamAhead(resolveId: string, streamId: number, startSec: number, maxHeight: number): Promise<WarmPace | null> {
  const key = keyOf(resolveId, streamId);
  const existing = warmed.get(key);
  if (existing) return existing.pace;
  const opened = openResolvedStream(resolveId, streamId);
  // A stream that wouldn't open is opened again, and fails properly, when played.
  opened.catch(() => warmed.delete(key));
  const pace = opened
    .then((stream) => (stream.kind === "hls" ? warmStream(stream.token, startSec, maxHeight, knownBandwidth()) : null))
    .catch(() => null);
  warmed.set(key, { resolveId, opened, pace });
  return pace;
}

/** A stream whose warm-up missed its own playing time downloads slower than it plays. */
export function keptUp(pace: WarmPace | null): boolean {
  return pace?.keptUp ?? true;
}

/**
 * Autoplay's pick: the first of the best few matches whose warm-up keeps up with playback, warmed
 * one at a time so they don't share the connection. When none does, the best match. `onTry` hears
 * each stream as its turn starts; the ones not picked are closed.
 */
export async function pickKeepingUp(
  resolveId: string,
  streams: RankedStream[],
  startSec: number,
  maxHeight: number,
  onTry: (stream: RankedStream) => void = () => undefined,
): Promise<RankedStream | null> {
  const candidates = streams.slice(0, AUTOPLAY_TRIES);
  let picked: RankedStream | null = null;
  for (const stream of candidates) {
    onTry(stream);
    if (keptUp(await warmStreamAhead(resolveId, stream.id, startSec, maxHeight))) {
      picked = stream;
      break;
    }
  }
  picked ??= candidates[0] ?? null;
  for (const stream of candidates) if (stream !== picked) dropWarmedStream(resolveId, stream.id);
  return picked;
}

/** The stream opened ahead for Play, now the caller's to play and close. */
export function takeWarmed(resolveId: string, streamId: number): Promise<OpenedStream> | null {
  const key = keyOf(resolveId, streamId);
  const entry = warmed.get(key);
  warmed.delete(key);
  return entry?.opened ?? null;
}

function close(key: string, entry: Warmed) {
  warmed.delete(key);
  void entry.opened.then((stream) => closeStream(stream.token)).catch(() => undefined);
}

/** Closes one stream opened ahead that won't be played. */
export function dropWarmedStream(resolveId: string, streamId: number): void {
  const key = keyOf(resolveId, streamId);
  const entry = warmed.get(key);
  if (entry) close(key, entry);
}

/** Closes what was opened ahead for a search and never played. */
export function dropWarmed(resolveId: string): void {
  for (const [key, entry] of warmed) if (entry.resolveId === resolveId) close(key, entry);
}
