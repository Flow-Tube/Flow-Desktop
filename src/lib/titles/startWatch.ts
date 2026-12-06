/** No new data for this long while starting: the stream is dead, not slow. */
export const NO_DATA_MS = 10_000;
/** Still no picture after this long, however much arrived: the next source gets its turn. */
export const NO_PICTURE_MS = 60_000;
/** A start this slow says so, with how much has loaded and a way to move on. */
export const SLOW_NOTICE_MS = 8_000;
/** Streams the relay doesn't count (MKV remuxes, saved files) keep the old flat limit. */
export const UNCOUNTED_MS = 25_000;

export interface StartState {
  /** Since the player attached the stream. */
  elapsedMs: number;
  /** Since the relay last reported new bytes; `null` when the stream isn't counted. */
  idleMs: number | null;
}

export type StartVerdict = { verdict: "wait" } | { verdict: "slow" } | { verdict: "fail"; detail: string };

/**
 * What the start watchdog does with a stream that hasn't shown a picture yet: keep waiting while
 * its data arrives, say it is slow after a few seconds, and give up when data stops or the picture
 * never comes.
 */
export function judgeStart({ elapsedMs, idleMs }: StartState): StartVerdict {
  if (idleMs === null) {
    if (elapsedMs >= UNCOUNTED_MS) return { verdict: "fail", detail: "no picture after 25 s" };
  } else if (idleMs >= NO_DATA_MS) {
    return { verdict: "fail", detail: "no data for 10 s while starting" };
  } else if (elapsedMs >= NO_PICTURE_MS) {
    return { verdict: "fail", detail: "no picture after 60 s" };
  }
  return elapsedMs >= SLOW_NOTICE_MS ? { verdict: "slow" } : { verdict: "wait" };
}
