import { useLocation } from "react-router-dom";
import { usePlayerStore } from "../store/usePlayerStore";

/**
 * Whether the bars above the page let the glow over the player through. Solid again the moment
 * the video reaches them, with no fade, so the picture never shows behind the search box.
 */
export function useTopChromeSeeThrough(): boolean {
  const isWatchPage = useLocation().pathname.startsWith("/watch/");
  return usePlayerStore((s) => s.isAmbientSpreadShown && s.isPlayerBelowTopbar) && isWatchPage;
}
