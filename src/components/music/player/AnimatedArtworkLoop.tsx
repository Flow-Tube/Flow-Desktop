import { lazy, Suspense } from "react";

import { useAnimatedArtwork } from "../../../lib/useAnimatedArtwork";
import type { SongItem } from "../../../types/music";

const AnimatedArtworkVideo = lazy(() => import("./AnimatedArtworkVideo"));

/**
 * An album's motion artwork looping over its cover. Muted and with a player of its own, so it never
 * touches the song; it fades in on its first frame and holds still while the window is hidden.
 *
 * `objectPosition` picks which part of the loop shows when it is cropped, as Immersive does for its
 * cover. While not `running`, such as behind full-screen lyrics, it holds its frame.
 */
export function AnimatedArtworkLoop({
  track,
  objectPosition = "object-center",
  running = true,
}: {
  track: SongItem;
  objectPosition?: string;
  running?: boolean;
}) {
  const { loopUrl, onFailed } = useAnimatedArtwork(track);
  if (!loopUrl) return null;
  return (
    <Suspense fallback={null}>
      <AnimatedArtworkVideo loopUrl={loopUrl} onFailed={onFailed} objectPosition={objectPosition} running={running} />
    </Suspense>
  );
}
