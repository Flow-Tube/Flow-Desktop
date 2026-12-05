import { useEffect, useState } from "react";

/** What the Movies & TV controls show about the video element. */
export interface TitleVideoState {
  playing: boolean;
  /** Stalled waiting for data while meant to be playing. */
  waiting: boolean;
  currentTime: number;
  duration: number;
  /** Where the buffered range around the playhead ends. */
  bufferedEnd: number;
}

const EVENTS = ["play", "pause", "playing", "waiting", "canplay", "timeupdate", "durationchange", "progress", "seeking", "seeked", "ended", "emptied"] as const;

function read(video: HTMLVideoElement): TitleVideoState {
  const t = video.currentTime;
  let bufferedEnd = 0;
  for (let i = 0; i < video.buffered.length; i += 1) {
    if (video.buffered.start(i) <= t + 0.5 && video.buffered.end(i) >= t) bufferedEnd = video.buffered.end(i);
  }
  return {
    playing: !video.paused && !video.ended,
    waiting: !video.paused && (video.seeking || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA),
    currentTime: t,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    bufferedEnd,
  };
}

/** The video's play state, position and buffer, re-read on its own events (a few times a second). */
export function useTitleVideoState(video: HTMLVideoElement | null): TitleVideoState {
  const [state, setState] = useState<TitleVideoState>({ playing: false, waiting: false, currentTime: 0, duration: 0, bufferedEnd: 0 });
  useEffect(() => {
    if (!video) return;
    const update = () => setState(read(video));
    update();
    for (const event of EVENTS) video.addEventListener(event, update);
    return () => {
      for (const event of EVENTS) video.removeEventListener(event, update);
    };
  }, [video]);
  return state;
}
