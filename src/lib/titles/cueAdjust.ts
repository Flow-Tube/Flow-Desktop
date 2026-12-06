import { useEffect } from "react";

/** How far each cue was moved already, so moving again only adds the difference. */
const shifted = new WeakMap<TextTrackCue, number>();

interface Cue {
  startTime: number;
  endTime: number;
}

/** Moves every cue to `offsetSec` from where its file put it; cues added later catch up on the next call. */
export function retimeCues(cues: ArrayLike<Cue & object>, offsetSec: number): void {
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const before = shifted.get(cue as TextTrackCue) ?? 0;
    const delta = offsetSec - before;
    if (delta === 0) continue;
    cue.startTime = Math.max(0, cue.startTime + delta);
    cue.endTime = Math.max(cue.startTime, cue.endTime + delta);
    shifted.set(cue as TextTrackCue, offsetSec);
  }
}

/** The shared caption position for native cues: their bottom this far up the picture, in percent. */
export function placeCues(cues: ArrayLike<object>, bottomPercent: number): void {
  const line = Math.min(95, Math.max(10, 100 - bottomPercent));
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i] as Partial<VTTCue>;
    if (!("line" in cue)) continue;
    cue.snapToLines = false;
    cue.lineAlign = "end";
    cue.line = line;
  }
}

/**
 * Keeps the showing subtitle track at the viewer's timing offset and caption position. Streams add
 * cues as segments load, so it checks again every second.
 */
export function useCueAdjust(video: HTMLVideoElement | null, offsetSec: number, bottomPercent: number, subtitleId: string | null): void {
  useEffect(() => {
    if (!video) return;
    const apply = () => {
      for (const track of Array.from(video.textTracks)) {
        if (track.mode !== "showing" || !track.cues) continue;
        retimeCues(track.cues as unknown as ArrayLike<Cue & object>, offsetSec);
        placeCues(track.cues, bottomPercent);
      }
    };
    apply();
    const timer = window.setInterval(apply, 1_000);
    return () => window.clearInterval(timer);
  }, [video, offsetSec, bottomPercent, subtitleId]);
}
