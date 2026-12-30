import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { readStreamInfoEntry } from "./streamResolution";
import { wantsBackgroundTab } from "./clickIntent";
import { CARD_FOCUS_ATTR } from "./cardNavigation";
import { IS_MACOS_RUNTIME } from "./platform";
import { tabsEnabled } from "./tabs/tabsEnabled";
import { shortsPlayerDisabledNow } from "./useShortsContent";
import { openAppWindow, type WindowVideoHandoff } from "./api/appWindow";
import { usePlayerStore } from "../store/usePlayerStore";
import { isPrivatePlay } from "../store/usePrivatePlayStore";
import { activeTab, useTabsStore, type ParkedVideo } from "../store/useTabsStore";
import { currentEntry } from "./tabs/tabHistory";
import { closeTabWithPlayback, playerSnapshot } from "./tabs/tabPlayback";
import { useUiStore } from "../store/useUiStore";
import { getString } from "./i18n/index";
import type { VideoSummary } from "../types/video";

/** The page a card opens: a Short in the Shorts player unless that's off, a channel result on its channel page. */
export function routeForVideo(video: Pick<VideoSummary, "id" | "isShort">): string {
  if (video.id.startsWith("channel:")) return `/channel/${video.id.slice("channel:".length)}`;
  return video.isShort && !shortsPlayerDisabledNow() ? `/shorts/${video.id}` : `/watch/${video.id}`;
}

/**
 * Opens `route` in a background tab; false, and nothing opened, while tabs are off.
 * `title` names the tab until its page is first shown and names itself.
 */
export function openInNewTab(route: string, title?: string): boolean {
  if (!tabsEnabled()) return false;
  useTabsStore.getState().openTab(route, { title });
  return true;
}

export async function openInNewWindow(route: string, handoff: WindowVideoHandoff | null = null): Promise<boolean> {
  try {
    await openAppWindow(route, handoff);
    return true;
  } catch (error) {
    console.error("Failed to open a new window", error);
    useUiStore.getState().showToast({ variant: "error", message: getString("window_open_failed") });
    return false;
  }
}

function handoffFor(video: ParkedVideo, playing: boolean, playbackRate: number | null): WindowVideoHandoff {
  const stream = readStreamInfoEntry(video.videoId);
  return {
    queue: video.queue,
    currentIndex: video.currentIndex,
    playlistContext: video.playlistContext,
    positionSeconds: video.positionSeconds,
    playing,
    playbackRate,
    stream: stream ? { info: stream.info, resolvedAt: stream.resolvedAt } : null,
    incognito: isPrivatePlay("video", video.videoId),
  };
}

/**
 * Moves the playing video into a new window, picking up at the same second,
 * and takes this tab back to the page before it.
 */
export async function moveVideoToNewWindow(): Promise<void> {
  const player = usePlayerStore.getState();
  const video = playerSnapshot(player);
  if (!video) return;
  if (!(await openInNewWindow(`/watch/${video.videoId}`, handoffFor(video, player.isPlaying, player.playbackRate)))) return;

  usePlayerStore.getState().dismissVideoPlayer();
  const tabs = useTabsStore.getState();
  if (activeTab(tabs).index > 0) tabs.go(-1);
  else tabs.replace("/");
}

/** Opens a tab's page in a new window, bringing its video along, and closes the tab here. */
export async function moveTabToNewWindow(tabId: string): Promise<void> {
  const tabs = useTabsStore.getState();
  const tab = tabs.tabs.find((candidate) => candidate.id === tabId);
  if (!tab) return;
  const page = currentEntry(tab);
  const route = page.pathname + page.search + page.hash;
  const player = usePlayerStore.getState();
  const owned = tabs.playerTabId === tabId ? playerSnapshot(player) : null;
  const video = owned ?? tabs.parked[tabId] ?? null;
  const handoff = video && route.startsWith(`/watch/${video.videoId}`) ? handoffFor(video, owned ? player.isPlaying : false, owned ? player.playbackRate : null) : null;
  if (!(await openInNewWindow(route, handoff))) return;

  if (useTabsStore.getState().tabs.length > 1) {
    closeTabWithPlayback(tabId);
    return;
  }
  // The window's last tab stays, back on Home.
  if (owned) usePlayerStore.getState().dismissVideoPlayer();
  useTabsStore.getState().unpark(tabId);
  useTabsStore.getState().push("/");
}

/**
 * Middle-click on a card opens its page in a background tab. Pressing the
 * middle button would otherwise start the webview's autoscroll.
 */
export function backgroundTabClickProps(route: string, title?: string) {
  return {
    onMouseDown: (event: ReactMouseEvent) => {
      if (event.button === 1 && tabsEnabled()) event.preventDefault();
    },
    onAuxClick: (event: ReactMouseEvent) => {
      if (event.button !== 1 || !openInNewTab(route, title)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/** For a card's click handler: true when the click asked for a background tab and got one. */
export function openedInBackgroundTab(event: ReactMouseEvent | undefined, route: string, title?: string): boolean {
  if (!event || !wantsBackgroundTab(event) || !openInNewTab(route, title)) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/**
 * Makes a card's main element reachable with Tab and the arrow keys: Enter opens it, and
 * Cmd+Enter (Ctrl+Enter elsewhere) opens it in a background tab, as Cmd-click does.
 */
export function cardKeyboardProps(open: () => void, route: string | null, title?: string) {
  return {
    tabIndex: 0,
    role: "link" as const,
    [CARD_FOCUS_ATTR]: "",
    onKeyDown: (event: ReactKeyboardEvent) => {
      if (event.key !== "Enter" || event.altKey || event.shiftKey) return;
      event.preventDefault();
      const wantsTab = IS_MACOS_RUNTIME ? event.metaKey : event.ctrlKey;
      if (wantsTab && route && openInNewTab(route, title)) return;
      open();
    },
  };
}
