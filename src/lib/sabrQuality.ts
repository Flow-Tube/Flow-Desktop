import { codecFamily } from "./codecHealth";
import { codecRank } from "./codecPreference";
import {
  autoBitrateCapKbps,
  pickAutoVideoTrack,
  type DashVideoTrack,
  type PlayerBox,
} from "./dashVideoTrack";
import type { StreamVariant } from "../types/video";

// A SABR session hands its segments over from the backend's buffer, so dash.js can't time the
// connection and its own ladder would climb to the top. The player picks one quality instead, and
// drops it when playback stalls. The rules and times are Flow for Android's.

/** Of the measured speed, the share video may take; the rest is audio and headroom. */
const VIDEO_SPEED_SHARE = 0.7;

/** Above the minute the backend waits for a segment that is still arriving; dash.js's own 20 s cut it off. */
export const SABR_REQUEST_TIMEOUT_MS = 65_000;

export const videoBudgetKbps = (speedKbps: number | null): number =>
  speedKbps === null ? Number.POSITIVE_INFINITY : speedKbps * VIDEO_SPEED_SHARE;

/**
 * What Auto plays: the best quality that fits the budget, no larger than fills the player. The
 * one already playing is kept while it does both.
 */
export function pickSabrAutoQuality(input: {
  tracks: DashVideoTrack[];
  preferredCodec: string;
  box: PlayerBox | null;
  budgetKbps: number;
  currentId?: string | null;
}): { id: string; setId: string; kbps: number } | null {
  const { tracks, preferredCodec, box, budgetKbps, currentId } = input;
  const track = pickAutoVideoTrack(tracks, preferredCodec, box);
  if (!track?.id) return null;
  const cap = autoBitrateCapKbps(track, box);
  const ladder = (track.bitrateList ?? [])
    .flatMap(({ id, bandwidth }) => (id && bandwidth ? [{ id, setId: String(track.id), kbps: Math.ceil(bandwidth / 1000) }] : []))
    .sort((left, right) => right.kbps - left.kbps);
  const affordable = ladder.filter((item) => item.kbps <= budgetKbps);
  const best = affordable.find((item) => cap < 0 || item.kbps <= cap) ?? ladder[ladder.length - 1] ?? null;
  // A smaller player is no reason to load another quality.
  const current = affordable.find((item) => item.id === currentId);
  return current && best && current.kbps > best.kbps ? current : best;
}

/** The quality to drop to after a stall, in the same codec when it has one. Null at the bottom. */
export function lowerQuality(
  qualities: StreamVariant[],
  currentId: string | null | undefined,
  budgetKbps: number,
): StreamVariant | null {
  const current = qualities.find((quality) => quality.id === currentId);
  if (!current) return null;
  const lower = qualities.filter(
    (quality) => quality.isPlayable && (quality.height ?? 0) < (current.height ?? 0) && !quality.qualityLabel?.includes("HDR"),
  );
  const family = codecFamily(current.mimeType);
  const sameCodec = lower.filter((quality) => codecFamily(quality.mimeType) === family);
  const pool = [...(sameCodec.length > 0 ? sameCodec : lower)].sort(
    (left, right) =>
      (right.height ?? 0) - (left.height ?? 0) ||
      codecRank(left.mimeType) - codecRank(right.mimeType) ||
      (right.bitrate ?? 0) - (left.bitrate ?? 0),
  );
  return pool.find((quality) => (quality.bitrate ?? 0) / 1000 <= budgetKbps) ?? pool[pool.length - 1] ?? null;
}

// How long a stall may last before the quality drops. A session starts with a wait YouTube asks
// for, about 5 s, and then its first segment. A seek or a switch only waits for a segment.
const STALL_LIMIT_MS = { starting: 20_000, refilling: 8_000, playing: 3_000 };
const LOAD_GRACE_MS = 10_000;
const SEEK_GRACE_MS = 6_000;
const SWITCH_GRACE_MS = 15_000;

// A segment that came faster was already in the backend's buffer.
const WAITED_MS = 500;
const SPEEDS_KEPT = 3;

/** The speed of the last segments the player had to wait for, which is the connection's own. */
export class WaitedSpeed {
  private speeds: number[] = [];

  note(timing: { elapsedMs: number; kbps: number }): void {
    if (timing.elapsedMs < WAITED_MS) return;
    this.speeds = [timing.kbps, ...this.speeds].slice(0, SPEEDS_KEPT);
  }

  /** The best of them: a wait also holds whatever else the session was doing. */
  get kbps(): number | null {
    return this.speeds.length > 0 ? Math.max(...this.speeds) : null;
  }
}

/** Nothing left to play. WebKit keeps `readyState` up during a seek whose picture has not arrived. */
export const isStarved = (video: Pick<HTMLVideoElement, "seeking" | "readyState">): boolean =>
  video.seeking || video.readyState < 3;

/** Further from its target than this, a finished seek has missed it. */
const SEEK_MISS_S = 1;

/**
 * Switches a web client's stream to another quality. dash.js finishes the running download first,
 * which takes a slow connection a minute, so a starved player seeks to where it is, which drops it.
 * Its own forced replacement empties the buffer instead, and WebKit then loses a seek under way.
 */
export function switchVideoQuality(
  player: { setRepresentationForTypeById: (type: string, id: string) => void },
  video: HTMLVideoElement,
  id: string,
): void {
  player.setRepresentationForTypeById("video", id);
  if (!isStarved(video)) return;
  const target = video.currentTime;
  const done = new AbortController();
  // Another seek takes over from this one.
  video.addEventListener("seeking", () => video.currentTime !== target && done.abort(), { signal: done.signal });
  // Now and then WebKit still ends the seek elsewhere, with the target loaded by then.
  video.addEventListener(
    "seeked",
    () => {
      done.abort();
      if (Math.abs(video.currentTime - target) > SEEK_MISS_S) video.currentTime = target;
    },
    { signal: done.signal },
  );
  video.currentTime = target;
}

/** Decides when playback has stalled long enough to drop the quality. */
export class StallWatch {
  private phase: keyof typeof STALL_LIMIT_MS = "starting";
  private stalledSince: number | null = null;
  private settledAfter: number;

  constructor(now: number) {
    this.settledAfter = now + LOAD_GRACE_MS;
  }

  seeked(now: number): void {
    this.refill(now + SEEK_GRACE_MS);
  }

  /** True when the quality should drop now, which starts a new grace period. */
  check(state: "idle" | "playing" | "stalled", now: number): boolean {
    if (state !== "stalled") {
      this.stalledSince = null;
      if (state === "playing") this.phase = "playing";
      return false;
    }
    this.stalledSince ??= now;
    if (now - this.stalledSince < STALL_LIMIT_MS[this.phase] || now < this.settledAfter) return false;
    this.refill(now + SWITCH_GRACE_MS);
    return true;
  }

  private refill(settledAfter: number): void {
    if (this.phase === "playing") this.phase = "refilling";
    this.stalledSince = null;
    this.settledAfter = Math.max(this.settledAfter, settledAfter);
  }
}
