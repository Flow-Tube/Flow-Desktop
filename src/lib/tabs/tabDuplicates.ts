import type { ParkedVideo } from "../../store/useTabsStore";
import { currentEntry, type TabEntry, type TabHistory } from "./tabHistory";

/** Where in a video a link starts, or who shared it: the same page either way. */
const IGNORED_PARAMS = new Set(["t", "start", "si"]);

/** What makes two pages the same: path and query, minus timestamps, in any order; the hash is ignored. */
export function tabPageKey(entry: Pick<TabEntry, "pathname" | "search">): string {
  const pathname = entry.pathname.length > 1 ? entry.pathname.replace(/\/+$/, "") : entry.pathname;
  const params = [...new URLSearchParams(entry.search)]
    .filter(([name]) => !IGNORED_PARAMS.has(name))
    .sort(([a, aValue], [b, bValue]) => (a === b ? aValue.localeCompare(bValue) : a.localeCompare(b)));
  const query = new URLSearchParams(params).toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Tabs on the same page as another tab, in tab order; a tab on a page of its own is left out. */
export function duplicateTabGroups(tabs: TabHistory[]): TabHistory[][] {
  const byPage = new Map<string, TabHistory[]>();
  for (const tab of tabs) {
    const key = tabPageKey(currentEntry(tab));
    byPage.set(key, [...(byPage.get(key) ?? []), tab]);
  }
  return [...byPage.values()].filter((group) => group.length > 1);
}

export interface KeeperContext {
  activeId: string;
  playerTabId: string | null;
  parked: Record<string, ParkedVideo>;
}

/** The copy that stays: the one you are on, else the one playing, else one holding a paused video, else the first. */
export function duplicateKeeper(group: TabHistory[], context: KeeperContext): TabHistory {
  const first = group[0];
  if (!first) throw new Error("A duplicate group has at least two tabs");
  return (
    group.find((tab) => tab.id === context.activeId) ??
    group.find((tab) => tab.id === context.playerTabId) ??
    group.find((tab) => context.parked[tab.id]) ??
    first
  );
}

export interface DuplicateClosePlan {
  /** For each tab that closes, the copy that stays open in its place. */
  keeperOf: Map<string, string>;
}

export function planDuplicateClose(tabs: TabHistory[], context: KeeperContext): DuplicateClosePlan {
  const keeperOf = new Map<string, string>();
  for (const group of duplicateTabGroups(tabs)) {
    const keeper = duplicateKeeper(group, context);
    for (const tab of group) if (tab.id !== keeper.id) keeperOf.set(tab.id, keeper.id);
  }
  return { keeperOf };
}
