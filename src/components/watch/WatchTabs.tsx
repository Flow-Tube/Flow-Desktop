import { useEffect, useRef, useState, type ReactNode } from "react";

import { UnderlineTabs } from "../ui/UnderlineTabs";
import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { setSettingValue, useAppSettingsStore } from "../../store/useAppSettingsStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import {
  PANEL_TABS,
  WATCH_TABS,
  availableTabs,
  flagsFor,
  shownTab,
  tabFromFlags,
  type PanelFlags,
  type WatchTabKey,
} from "./watchTabRules";

/** Chapters, live chat and the queue scroll inside themselves, so they take the panel's height. */
const FILLS: ReadonlySet<WatchTabKey> = new Set(Object.keys(PANEL_TABS) as WatchTabKey[]);
const CONTENT_TABS = WATCH_TABS.filter((key) => !FILLS.has(key));
// Below `lg` the page scrolls, so a filling panel gets the sidebar panel's height instead.
const FILL_PANEL = "h-[min(720px,calc(100vh-140px-var(--app-tabbar-height,0px)))] min-h-[450px] w-full lg:h-full lg:min-h-0";

interface WatchTabsProps {
  videoId: string;
  /**
   * What each tab shows. A tab left out isn't shown; one given as null is shown with nothing in
   * it for now, so the tab doesn't jump away while its content is elsewhere (live chat in fullscreen).
   */
  panels: Partial<Record<WatchTabKey, ReactNode>>;
  chatIsReplay?: boolean;
}

function panelFlags(state: PanelFlags): PanelFlags {
  return {
    isChaptersPanelOpen: state.isChaptersPanelOpen,
    isLiveChatOpen: state.isLiveChatOpen,
    isQueuePanelOpen: state.isQueuePanelOpen,
  };
}

function sameFlags(a: PanelFlags, b: PanelFlags): boolean {
  return a.isChaptersPanelOpen === b.isChaptersPanelOpen && a.isLiveChatOpen === b.isLiveChatOpen && a.isQueuePanelOpen === b.isQueuePanelOpen;
}

/** Keeps the player's panel flags in step with the open tab, so its buttons show it as on. */
function syncFlags(active: WatchTabKey | null) {
  const wanted = flagsFor(active);
  if (!sameFlags(panelFlags(usePlayerStore.getState()), wanted)) usePlayerStore.setState(wanted);
}

/*
  The "Tabs beside the player" layout (#819). A tab is drawn the first time it opens and then stays,
  hidden, until the video changes, so switching back keeps comments loaded and scrolled. The
  player's chapters, chat and queue buttons open their tab instead of a panel above Related.
*/
export function WatchTabs({ videoId, panels, chatIsReplay = false }: WatchTabsProps) {
  const remembered = useAppSettingsStore((state) => state.values[SETTINGS.WATCH_TAB]);
  const available = availableTabs(Object.fromEntries(WATCH_TABS.map((key) => [key, panels[key] !== undefined])));
  // A playlist started from another page opens the watch page with its queue already set (#884).
  const [wanted, setWanted] = useState<string | undefined>(() =>
    usePlayerStore.getState().isQueuePanelOpen ? "queue" : remembered,
  );
  const active = shownTab(available, wanted);
  const fallback = shownTab(available.filter((key) => CONTENT_TABS.includes(key)), remembered);

  const [visited, setVisited] = useState<{ videoId: string; keys: ReadonlySet<WatchTabKey> }>({ videoId, keys: new Set() });
  const visitedKeys = visited.videoId === videoId ? visited.keys : new Set<WatchTabKey>();
  useEffect(() => {
    if (!active) return;
    setVisited((previous) => {
      const keys = previous.videoId === videoId ? previous.keys : new Set<WatchTabKey>();
      return keys.has(active) ? previous : { videoId, keys: new Set([...keys, active]) };
    });
  }, [active, videoId]);

  const activeRef = useRef(active);
  const fallbackRef = useRef(fallback);
  const rememberedRef = useRef(remembered);
  activeRef.current = active;
  fallbackRef.current = fallback;
  rememberedRef.current = remembered;

  useEffect(() => {
    syncFlags(active);
  }, [active, videoId]);

  useEffect(
    () =>
      usePlayerStore.subscribe((state, previous) => {
        const next = panelFlags(state);
        const before = panelFlags(previous);
        // A new video goes back to the saved tab, except in a queue: starting a playlist or a mix opens
        // the Queue (#884), and the next video in it stays there. The store's queue flag says both.
        if (state.currentVideo?.id !== previous.currentVideo?.id) {
          setWanted(state.isQueuePanelOpen ? "queue" : rememberedRef.current);
          syncFlags(state.isQueuePanelOpen ? "queue" : activeRef.current);
          return;
        }
        if (sameFlags(before, next)) return;
        const to = tabFromFlags(before, next, activeRef.current, fallbackRef.current);
        if (to !== activeRef.current) setWanted(to ?? undefined);
      }),
    [],
  );

  const choose = (key: WatchTabKey) => {
    setWanted(key);
    void setSettingValue(SETTINGS.WATCH_TAB, key);
  };

  const labels: Record<WatchTabKey, string> = {
    info: getString("watch_tab_info"),
    comments: getString("watch_comments"),
    related: getString("watch_tab_related"),
    chapters: getString("watch_tab_chapters"),
    chat: getString(chatIsReplay ? "live_chat_replay_title" : "live_chat_title"),
    queue: getString("queue_title"),
  };

  if (!active) return null;

  return (
    <div className="flex w-full min-w-0 flex-col lg:h-full lg:min-h-0">
      <div className="sticky top-0 z-20 shrink-0 border-b border-outline-soft bg-background px-2 lg:static">
        <UnderlineTabs
          groups={[{ key: "watch", tabs: available.map((key) => ({ key, label: labels[key] })) }]}
          active={active}
          onChange={choose}
          label={getString("watch_tabs_label")}
        />
      </div>
      <div className="min-h-0 flex-1 overscroll-contain pt-3 lg:overflow-y-auto lg:p-2">
        {available.map((key) =>
          key === active || visitedKeys.has(key) ? (
            <div
              key={key}
              role="tabpanel"
              aria-label={labels[key]}
              hidden={key !== active}
              className={key !== active ? "hidden" : FILLS.has(key) ? FILL_PANEL : "flex w-full flex-col gap-5"}
            >
              {panels[key]}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
