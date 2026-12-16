/**
 * Syncing lyrics by hand, line by line: the song plays and each tap stamps the next line with the
 * time it is at. Pure, so the dialog only holds the state and the keys.
 */

const HEADER_TAG = /^\s*\[[a-zA-Z#]+:[^\]]*]\s*$/;
const TIME_TAGS = /^(\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?])+\s*/;

export interface TapSync {
  lines: readonly string[];
  /** The time each line starts, in ms, or null until it is stamped. Stamps fill from the top. */
  stamps: readonly (number | null)[];
}

/** The lines to sync from the editor's text: LRC tags and header lines dropped, blank lines left out. */
export function syncLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => !HEADER_TAG.test(line))
    .map((line) => line.replace(TIME_TAGS, "").trim())
    .filter(Boolean);
}

export function startTapSync(lines: readonly string[]): TapSync {
  return { lines, stamps: lines.map(() => null) };
}

/** The line the next tap stamps, or null once every line has its time. */
export function nextLine(sync: TapSync): number | null {
  const index = sync.stamps.indexOf(null);
  return index < 0 ? null : index;
}

/** Stamps the next line at `timeMs`, never before the line above it, so the lines stay in order. */
export function stamp(sync: TapSync, timeMs: number): TapSync {
  const index = nextLine(sync);
  if (index === null) return sync;
  const previous = index > 0 ? (sync.stamps[index - 1] ?? 0) : 0;
  const stamps = [...sync.stamps];
  stamps[index] = Math.max(previous, Math.round(Math.max(0, timeMs)));
  return { ...sync, stamps };
}

/** Takes back the last stamp, and returns the time it had so the song can go back there. */
export function undo(sync: TapSync): { sync: TapSync; timeMs: number | null } {
  const next = nextLine(sync);
  const index = (next ?? sync.lines.length) - 1;
  if (index < 0) return { sync, timeMs: null };
  const stamps = [...sync.stamps];
  const timeMs = stamps[index] ?? null;
  stamps[index] = null;
  return { sync: { ...sync, stamps }, timeMs };
}

/** `mm:ss.xx`, the time format of an LRC line. */
export function lrcTime(ms: number): string {
  const hundredths = Math.round(Math.max(0, ms) / 10);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = Math.floor((hundredths % 6000) / 100);
  const rest = hundredths % 100;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(rest).padStart(2, "0")}`;
}

/** The synced lyrics as LRC text, or null while a line still has no time. */
export function toLrc(sync: TapSync): string | null {
  if (sync.lines.length === 0 || nextLine(sync) !== null) return null;
  return sync.lines.map((line, index) => `[${lrcTime(sync.stamps[index] ?? 0)}]${line}`).join("\n");
}
