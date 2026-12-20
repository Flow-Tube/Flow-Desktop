/**
 * Sets an element's speed so that it lasts. Loading a stream puts `playbackRate` back to
 * `defaultPlaybackRate`, so setting only the first loses the speed on the next load. Values that
 * are already right are left alone: WebKitGTK flushes its pipeline on every write.
 */
export function setMediaSpeed(element: HTMLMediaElement, rate: number): void {
  if (element.defaultPlaybackRate !== rate) element.defaultPlaybackRate = rate;
  if (Math.abs(element.playbackRate - rate) > 0.001) element.playbackRate = rate;
  if (!element.preservesPitch) element.preservesPitch = true;
}
