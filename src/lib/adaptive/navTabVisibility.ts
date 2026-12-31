export type BottomTabId = "home" | "shorts" | "music" | "subscriptions" | "library";

export interface BottomTabFlags {
  home: boolean;
  shorts?: boolean;
  music: boolean;
  subscriptions: boolean;
  library: boolean;
}

const BOTTOM_TAB_ORDER: readonly BottomTabId[] = ["home", "shorts", "music", "subscriptions", "library"];

/**
 * Visible iOS bottom-bar tabs in fixed order. Guarantees at least one tab stays visible
 * (falling back to `"home"`) even if synced/stored settings turn every tab off.
 */
export function visibleBottomTabIds(flags: BottomTabFlags): BottomTabId[] {
  const shown = BOTTOM_TAB_ORDER.filter((id) => Boolean(flags[id]));
  return shown.length > 0 ? shown : ["home"];
}

/**
 * True when `tab` is currently enabled and is the only visible bottom tab remaining,
 * so the Settings toggle disables turning it off.
 */
export function isLastVisibleBottomTab(flags: BottomTabFlags, tab: BottomTabId): boolean {
  if (!flags[tab]) return false;
  let count = 0;
  for (const id of BOTTOM_TAB_ORDER) {
    if (flags[id]) count += 1;
  }
  return count <= 1;
}
