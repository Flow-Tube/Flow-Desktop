import { useMemo } from "react";
import { useTabsStore } from "../../store/useTabsStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import { watchVideoIdFromPath } from "../watchRouteSync";
import { currentEntry, type TabHistory } from "./tabHistory";
import { resolveTabLabel } from "./tabLabel";
import type { SearchableTab } from "./tabSearch";
import type { TabStack } from "./tabStacks";

export interface TabSearchItem extends SearchableTab {
  tab: TabHistory;
  stackColor: string | null;
  active: boolean;
}

/** Every open tab with the name, channel and stack the tab search matches against. */
export function useTabSearchItems(unnamedStack: string): TabSearchItem[] {
  const tabs = useTabsStore((s) => s.tabs);
  const stacks = useTabsStore((s) => s.stacks);
  const titles = useTabsStore((s) => s.titles);
  const parked = useTabsStore((s) => s.parked);
  const activeId = useTabsStore((s) => s.activeId);
  const playing = usePlayerStore((s) => s.currentVideo);

  return useMemo(() => {
    const stackById = new Map<string, TabStack>(stacks.map((stack) => [stack.id, stack]));
    return tabs.map((tab) => {
      const watchId = watchVideoIdFromPath(currentEntry(tab).pathname);
      const parkedVideo = parked[tab.id];
      const playerVideo = watchId && playing?.id === watchId ? playing : null;
      const queued = parkedVideo?.queue.find((video) => video.id === parkedVideo.videoId);
      const stack = tab.stackId ? stackById.get(tab.stackId) : undefined;
      return {
        id: tab.id,
        tab,
        label: resolveTabLabel(tab, { title: titles[tab.id], parked: parkedVideo, playerTitle: playerVideo?.title ?? null }),
        channel: playerVideo?.channelName ?? queued?.channelName ?? null,
        stack: stack ? stack.name || unnamedStack : null,
        stackColor: stack?.color ?? null,
        active: tab.id === activeId,
      };
    });
  }, [tabs, stacks, titles, parked, activeId, playing, unnamedStack]);
}
