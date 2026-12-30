import type { MusicCodec } from "./api/music";

/**
 * What the music player does when its audio element fails, ported from the
 * Android service's recovery rules: each track gets a few recoveries, the count
 * resets after two minutes of clean playback, and the kind of failure decides
 * the remedy.
 */

/** Android's RECOVERY_SUCCESS_GRACE_MS: clean playback this long forgives earlier failures. */
export const RECOVERY_SUCCESS_GRACE_MS = 2 * 60_000;

/** Fresh links tried for one track before the error is shown. Each one walks the client ladder. */
export const MAX_RECOVERIES_PER_TRACK = 3;

/**
 * - `offline`: the connection is gone; wait for it and carry on.
 * - `decode`: the element could not decode or does not support the format; try the other codec.
 * - `link`: the link was refused, expired or stopped sending; fetch a fresh one.
 */
export type MediaFailure = "offline" | "decode" | "link";

// HTMLMediaElement's MediaError codes.
const MEDIA_ERR_DECODE = 3;
const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

/** Whether `code` may mean a format the element can't play. A refused link gives the same code. */
export const mayBeDecodeFailure = (code: number | null): boolean =>
  code === MEDIA_ERR_DECODE || code === MEDIA_ERR_SRC_NOT_SUPPORTED;

/**
 * `code` is the element's `error.code`, or null for a stall with no error.
 * `refused` is whether YouTube refused the link, which only the proxy knows.
 */
export function classifyMediaFailure(code: number | null, online: boolean, refused = false): MediaFailure {
  if (!online) return "offline";
  return mayBeDecodeFailure(code) && !refused ? "decode" : "link";
}

/** The `ErrorResponse.kind` each failure is shown as once recovery gives up. */
export const MEDIA_FAILURE_KIND: Record<MediaFailure, string> = {
  offline: "network",
  decode: "mediaDecode",
  link: "streamExpired",
};

export type RecoveryDecision = "waitForNetwork" | "retry" | "giveUp";

/** The codec of a link with this mime type. */
export function codecOfMime(mimeType: string): MusicCodec {
  const mime = mimeType.toLowerCase();
  return mime.includes("opus") || mime.includes("webm") ? "opus" : "aac";
}

interface TrackRecord {
  attempts: number;
  lastFailureAt: number;
  /** The codec asked for after the first one could not be decoded. */
  retryCodec: MusicCodec | null;
  /** Audio has played since the switch, so that codec decodes here. */
  retryPlayed: boolean;
}

export class RecoveryLedger {
  private readonly tracks = new Map<string, TrackRecord>();

  /**
   * Decides what to do about `failure` on `videoId`, counting the attempt it allows. `failedCodec`
   * is the codec of the link that failed; a decode failure asks for the other one next. Unknown,
   * it is taken as Opus, which most songs start with.
   */
  decide(videoId: string, failure: MediaFailure, now: number, failedCodec: MusicCodec | null = null): RecoveryDecision {
    // A lost connection is not the link's fault, so waiting for it costs no attempt.
    if (failure === "offline") return "waitForNetwork";
    const record = this.tracks.get(videoId) ?? { attempts: 0, lastFailureAt: now, retryCodec: null, retryPlayed: false };
    if (failure === "decode" && record.retryCodec) {
      // The other codec never played either, so no format left would. One that
      // did play and fails later has a dead link, which a fresh one fixes.
      if (!record.retryPlayed) return "giveUp";
    } else if (failure === "decode") {
      record.retryCodec = failedCodec === "aac" ? "opus" : "aac";
    }
    if (record.attempts >= MAX_RECOVERIES_PER_TRACK) return "giveUp";
    record.attempts += 1;
    record.lastFailureAt = now;
    this.tracks.set(videoId, record);
    return "retry";
  }

  /** Clean playback long enough after the last failure forgives the earlier attempts. */
  notePlaying(videoId: string, now: number): void {
    const record = this.tracks.get(videoId);
    if (!record) return;
    if (record.retryCodec) record.retryPlayed = true;
    if (now - record.lastFailureAt > RECOVERY_SUCCESS_GRACE_MS) record.attempts = 0;
  }

  /** The codec the track's next lookup should ask for, after a decode failure. */
  retryCodec(videoId: string): MusicCodec | null {
    return this.tracks.get(videoId)?.retryCodec ?? null;
  }

  /**
   * The user asked for a retry: start again from the first format. Keeping `retryCodec`
   * after it failed too made the next decode error give up at once, so Retry did nothing.
   */
  forgive(videoId: string): void {
    this.tracks.delete(videoId);
  }
}
