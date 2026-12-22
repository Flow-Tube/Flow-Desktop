import { useState } from "react";
import { useMotionValueEvent } from "framer-motion";

import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { sheetProgress } from "./musicSheet";

/** By this share of its way down, the closing player has left the bars at the bottom. */
const CLEARED = 0.12;

/**
 * Whether the full music player is open or still sliding away. Native bars sit over the whole web
 * view, so they wait for this instead of appearing on top of the closing player.
 */
export function useMusicPlayerCovers(): boolean {
  const open = useMusicPlayerStore((s) => s.currentTrack !== null && s.viewState !== "dock");
  const [up, setUp] = useState(() => sheetProgress.get() > CLEARED);
  useMotionValueEvent(sheetProgress, "change", (progress) => setUp(progress > CLEARED));
  return open || up;
}
