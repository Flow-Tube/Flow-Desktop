import { useCallback } from "react";

import { useSpoilerStore } from "../../store/useSpoilerStore";
import { SETTINGS } from "../settings/schema";
import { useBoolPref } from "../usePreference";

/** An episode's title, picture and description stay hidden while protection is on, it isn't watched and it wasn't shown on purpose. */
export function spoilerHidden(protect: boolean, watched: boolean, revealed: boolean): boolean {
  return protect && !watched && !revealed;
}

/** The episodes a season list shows: all of them, or the unwatched ones. */
export function visibleEpisodes<T extends { id: string }>(episodes: T[], watched: ReadonlySet<string>, hideWatched: boolean): T[] {
  return hideWatched ? episodes.filter((episode) => !watched.has(episode.id)) : episodes;
}

/** Whether an episode is hidden right now, by its id and whether it was watched. */
export function useSpoilerGuard(): (id: string, watched: boolean) => boolean {
  const [protect] = useBoolPref(SETTINGS.TITLES_SPOILER_BLUR, false);
  const revealed = useSpoilerStore((s) => s.revealed);
  return useCallback((id: string, watched: boolean) => spoilerHidden(protect, watched, revealed.has(id)), [protect, revealed]);
}
