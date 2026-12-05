/**
 * The connection speed Movies & TV playback last measured, so the next stream starts at a quality
 * it can carry instead of at the viewer's cap. The link belongs to the device, so every profile
 * shares it; a missing or blocked store only means the first segments measure again.
 */
import { profileStorage } from "../storage/profileStorage";

const STORAGE_KEY = "flow.titles.bandwidthBps";
/** Below this a reading is noise from a tiny playlist or a stalled request. */
const MIN_BPS = 100_000;
/** Start on a level that leaves this share of the speed free, so the buffer fills while it plays. */
const HEADROOM = 0.7;

let known: number | null = null;
let loaded = false;

function load(): number | null {
  try {
    const value = Number(profileStorage.getItem(STORAGE_KEY, "device"));
    return Number.isFinite(value) && value >= MIN_BPS ? value : null;
  } catch {
    return null;
  }
}

/** The last measured speed in bits per second, or `null` before any playback measured one. */
export function knownBandwidth(): number | null {
  if (!loaded) {
    known = load();
    loaded = true;
  }
  return known;
}

export function rememberBandwidth(bps: number): void {
  if (!Number.isFinite(bps) || bps < MIN_BPS) return;
  known = Math.round(bps);
  loaded = true;
  try {
    profileStorage.setItem(STORAGE_KEY, String(known), "device");
  } catch {
    // Kept for this session only.
  }
}

export interface StartLevel {
  height: number | null | undefined;
  bitrate: number | null | undefined;
}

/**
 * The level to start on: the tallest within the viewer's cap that `bandwidth` carries with
 * headroom, else the lightest within the cap. With no speed measured yet it is the lightest too:
 * the picture shows at once and Auto climbs as the first segments measure the link.
 */
export function startLevelFor(levels: StartLevel[], maxHeight: number, bandwidth: number | null): number {
  if (levels.length === 0) return -1;
  const withinCap = levels.map((level, index) => ({ ...level, index })).filter((level) => (level.height ?? 0) <= maxHeight);
  const pool = withinCap.length > 0 ? withinCap : levels.map((level, index) => ({ ...level, index }));
  const affordable = bandwidth === null ? [] : pool.filter((level) => (level.bitrate ?? 0) <= bandwidth * HEADROOM);
  const pick = (list: typeof pool, better: (a: (typeof pool)[number], b: (typeof pool)[number]) => boolean) =>
    list.reduce((best, level) => (better(level, best) ? level : best));
  if (affordable.length > 0) {
    return pick(affordable, (a, b) => (a.height ?? 0) > (b.height ?? 0) || ((a.height ?? 0) === (b.height ?? 0) && (a.bitrate ?? 0) > (b.bitrate ?? 0))).index;
  }
  return pick(pool, (a, b) => (a.bitrate ?? Infinity) < (b.bitrate ?? Infinity)).index;
}
