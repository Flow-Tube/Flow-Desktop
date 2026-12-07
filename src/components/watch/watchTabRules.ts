/** The sections of the watch page in the "Tabs beside the player" layout (#819), the playing session first (#884). */
export const WATCH_TABS = ["queue", "info", "chapters", "chat", "comments", "related"] as const;

export type WatchTabKey = (typeof WATCH_TABS)[number];

export const DEFAULT_WATCH_TAB: WatchTabKey = "related";

/** The tabs a player button opens, with the player store flag each one stands for. */
export const PANEL_TABS = {
  chapters: "isChaptersPanelOpen",
  chat: "isLiveChatOpen",
  queue: "isQueuePanelOpen",
} as const satisfies Partial<Record<WatchTabKey, string>>;

export type PanelTab = keyof typeof PANEL_TABS;
export type PanelFlags = Record<(typeof PANEL_TABS)[PanelTab], boolean>;

export function isWatchTab(value: string | undefined | null): value is WatchTabKey {
  return (WATCH_TABS as readonly string[]).includes(value ?? "");
}

/** The tabs to show, in order, from those the video has. */
export function availableTabs(has: Partial<Record<WatchTabKey, boolean>>): WatchTabKey[] {
  return WATCH_TABS.filter((key) => has[key]);
}

/** The tab to show: `wanted` when the video has it, else Related, else the first there is. */
export function shownTab(available: readonly WatchTabKey[], wanted: string | undefined | null): WatchTabKey | null {
  if (isWatchTab(wanted) && available.includes(wanted)) return wanted;
  if (available.includes(DEFAULT_WATCH_TAB)) return DEFAULT_WATCH_TAB;
  return available[0] ?? null;
}

/** The player store flags that match `active`, so the player's panel buttons show the open tab as on. */
export function flagsFor(active: WatchTabKey | null): PanelFlags {
  return {
    isChaptersPanelOpen: active === "chapters",
    isLiveChatOpen: active === "chat",
    isQueuePanelOpen: active === "queue",
  };
}

/**
 * What a change to the panel flags asks for: a player button that turned one on opens its tab, and
 * one that turned the open tab's flag off goes back to `fallback`. Anything else changes nothing.
 */
export function tabFromFlags(
  previous: PanelFlags,
  next: PanelFlags,
  active: WatchTabKey | null,
  fallback: WatchTabKey | null,
): WatchTabKey | null {
  for (const [tab, flag] of Object.entries(PANEL_TABS) as [PanelTab, keyof PanelFlags][]) {
    if (next[flag] && !previous[flag]) return tab;
  }
  for (const [tab, flag] of Object.entries(PANEL_TABS) as [PanelTab, keyof PanelFlags][]) {
    if (active === tab && previous[flag] && !next[flag]) return fallback;
  }
  return active;
}
