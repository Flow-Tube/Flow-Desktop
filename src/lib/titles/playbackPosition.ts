/** How close to the start position the element must get before its time is trusted. */
const REACHED_SLACK_SEC = 2;

/**
 * Where one attempt at a stream really is. Until the element reaches the start position its time
 * is the engine's 0, not the viewer's place, so a fallback, a retry or a save before then would
 * start over and overwrite the saved position.
 */
export interface PlaybackPosition {
  /** The viewer's place: the start position until it is reached, then the element's time. */
  sec: number;
  /** The last finite duration seen, kept after the engine detaches. */
  durationSec: number;
  /** Playback got to the start position, or the viewer moved it after playing. */
  reached: boolean;
  /** A frame played at least once in this attempt. */
  played: boolean;
}

export function startPosition(startAt: number): PlaybackPosition {
  return { sec: startAt, durationSec: 0, reached: startAt <= 0, played: false };
}

export function onTime(position: PlaybackPosition, currentSec: number, durationSec: number): void {
  if (Number.isFinite(durationSec) && durationSec > 0) position.durationSec = durationSec;
  if (!position.reached && currentSec >= position.sec - REACHED_SLACK_SEC) position.reached = true;
  if (position.reached) position.sec = currentSec;
}

export function onPlaying(position: PlaybackPosition, currentSec: number, durationSec: number): void {
  position.played = true;
  onTime(position, currentSec, durationSec);
}

/** A seek after playback began is the viewer's, wherever it lands. */
export function onSeeked(position: PlaybackPosition, currentSec: number, durationSec: number): void {
  if (position.played) position.reached = true;
  onTime(position, currentSec, durationSec);
}

/** Follows `video` for one attempt; returns the position and a function that stops following. */
export function followPosition(video: HTMLVideoElement, startAt: number): { position: PlaybackPosition; stop: () => void } {
  const position = startPosition(startAt);
  const time = () => onTime(position, video.currentTime, video.duration);
  const playing = () => onPlaying(position, video.currentTime, video.duration);
  const seeked = () => onSeeked(position, video.currentTime, video.duration);
  video.addEventListener("timeupdate", time);
  video.addEventListener("durationchange", time);
  video.addEventListener("playing", playing);
  video.addEventListener("seeked", seeked);
  return {
    position,
    stop: () => {
      video.removeEventListener("timeupdate", time);
      video.removeEventListener("durationchange", time);
      video.removeEventListener("playing", playing);
      video.removeEventListener("seeked", seeked);
    },
  };
}
