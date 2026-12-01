import { closeStream, openResolvedStream, warmStream, type OpenedStream } from "../api/mediaExt";
import { knownBandwidth } from "./bandwidth";

/** How long autoplay waits after the first stream for slower, possibly better, sources. */
export const AUTOPLAY_GRACE_MS = 4_000;

interface Warmed {
  resolveId: string;
  opened: Promise<OpenedStream>;
}

const warmed = new Map<string, Warmed>();
const keyOf = (resolveId: string, streamId: number) => `${resolveId}:${streamId}`;

/**
 * Opens a found stream before Play and has the backend fetch its first seconds from `startSec`,
 * so the player starts on data already here. Play takes it with `takeWarmed`.
 */
export function warmStreamAhead(resolveId: string, streamId: number, startSec: number, maxHeight: number): void {
  const key = keyOf(resolveId, streamId);
  if (warmed.has(key)) return;
  const opened = openResolvedStream(resolveId, streamId);
  // A stream that wouldn't open is opened again, and fails properly, when played.
  opened.then(
    (stream) => {
      if (stream.kind === "hls") void warmStream(stream.token, startSec, maxHeight, knownBandwidth()).catch(() => undefined);
    },
    () => warmed.delete(key),
  );
  warmed.set(key, { resolveId, opened });
}

/** The stream opened ahead for Play, now the caller's to play and close. */
export function takeWarmed(resolveId: string, streamId: number): Promise<OpenedStream> | null {
  const key = keyOf(resolveId, streamId);
  const entry = warmed.get(key);
  warmed.delete(key);
  return entry?.opened ?? null;
}

/** Closes what was opened ahead for a search and never played. */
export function dropWarmed(resolveId: string): void {
  for (const [key, entry] of warmed) {
    if (entry.resolveId !== resolveId) continue;
    warmed.delete(key);
    void entry.opened.then((stream) => closeStream(stream.token)).catch(() => undefined);
  }
}
