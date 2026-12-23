/**
 * Where the page's player has to go once its media loaded: the saved position, the place it was handed
 * over at, or one sought before then. The native player can take over earlier than that, when the
 * element still says 0:00, and starts here instead.
 */
export interface PageStart {
  /** The place `source` still has to go to, or null once its element went there. */
  pending: (source: string, opensAt: number) => number | null;
  /** The element of `source` is where it has to be. */
  arrived: (source: string) => void;
  /** A seek in `video` before then replaces the place, also one made before its source is known (""). */
  sought: (source: string, video: string | null, seconds: number) => void;
}

let state: { source: string; place: number | null } = { source: "", place: null };
let current: { source: string; opensAt: number } = { source: "", opensAt: 0 };
/** A place sought in a video that has no source yet. */
let early: { video: string | null; seconds: number } | null = null;

export const pageStart: PageStart = {
  pending: (source, opensAt) => (state.source === source ? state.place : opensAt),
  arrived: (source) => {
    state = { source, place: null };
  },
  sought: (source, video, seconds) => {
    if (source === "") early = { video, seconds };
    else if (state.source !== source || state.place !== null) state = { source, place: seconds };
  },
};

/** The page's player tells what it plays now and where that opens; the same source opened again starts over. */
export function setPageSource(source: string, video: string | null, opensAt: number) {
  if (source !== current.source) {
    state = source !== "" && early?.video === video ? { source, place: early.seconds } : { source: "", place: null };
    early = null;
  }
  current = { source, opensAt };
}

/** Where `video` is, or will be once its media loaded, in seconds. */
export function pagePlace(video: HTMLVideoElement): number {
  const pending = pageStart.pending(current.source, current.opensAt);
  if (pending !== null) return pending;
  return Number.isFinite(video.currentTime) ? video.currentTime : 0;
}

/** Leaves the page's own `video` at `seconds`, now or as soon as its media loaded. */
export function leavePageAt(video: HTMLVideoElement, seconds: number) {
  state = { source: current.source, place: video.readyState >= HTMLMediaElement.HAVE_METADATA ? null : seconds };
  video.currentTime = seconds;
}
