import type { ParkedVideo, TabTitle } from "../../store/useTabsStore";
import { getString } from "../i18n/index";
import { sectionTitleKey } from "../useResolvedWindowTitle";
import { watchVideoIdFromPath } from "../watchRouteSync";
import { currentEntry, type TabHistory } from "./tabHistory";

export interface TabLabelSources {
  title?: TabTitle;
  parked?: ParkedVideo;
  /** The title of the video in the player, when it is this tab's video. */
  playerTitle?: string | null;
}

/** The name a tab shows: what its page published, or the best guess from its address. */
export function resolveTabLabel(tab: TabHistory, { title, parked, playerTitle }: TabLabelSources): string {
  const entry = currentEntry(tab);
  if (title?.key === entry.key && title.text) return title.text;

  const watchId = watchVideoIdFromPath(entry.pathname);
  if (watchId) {
    const parkedTitle = parked?.queue.find((video) => video.id === watchId)?.title;
    return playerTitle || parkedTitle || getString("tabs_untitled");
  }
  if (entry.pathname === "/search") {
    const query = new URLSearchParams(entry.search).get("q")?.trim();
    if (query) return query;
  }
  const section = sectionTitleKey(entry.pathname);
  return section ? getString(section) : getString("tabs_untitled");
}
