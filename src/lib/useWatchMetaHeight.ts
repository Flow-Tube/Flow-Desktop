import { useEffect, type RefObject } from "react";

import { createFrameScheduler } from "./frameScheduler";

/** Read by the `watch-fit` utility in App.css. */
export const WATCH_META_HEIGHT_VAR = "--watch-meta-h";

/**
 * Writes the height of the block under the player (title, channel row) to `target` as
 * `--watch-meta-h`, so the tabs layout can size the player to the room that block leaves (#867).
 *
 * A new video starts again from the stylesheet's one-line guess. Narrowing the page can only wrap
 * the title onto more lines, so without the reset a long title would keep the player small for
 * every short title after it.
 */
export function useWatchMetaHeight(
  source: RefObject<HTMLElement | null>,
  target: RefObject<HTMLElement | null>,
  enabled: boolean,
  videoId: string | undefined,
): void {
  useEffect(() => {
    const block = source.current;
    const page = target.current;
    if (!enabled || !block || !page) return;
    page.style.removeProperty(WATCH_META_HEIGHT_VAR);
    let written = -1;
    // Read a frame later: writing from inside the observer resizes what it watches in the same frame.
    const scheduler = createFrameScheduler(() => {
      const height = block.offsetHeight;
      if (height === written) return;
      written = height;
      page.style.setProperty(WATCH_META_HEIGHT_VAR, `${height}px`);
    });
    const observer = new ResizeObserver(() => scheduler.schedule());
    observer.observe(block);
    return () => {
      observer.disconnect();
      scheduler.cancel();
      page.style.removeProperty(WATCH_META_HEIGHT_VAR);
    };
  }, [enabled, source, target, videoId]);
}
