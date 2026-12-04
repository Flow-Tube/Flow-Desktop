import { useTabsStore, type ClosedTab } from "../../store/useTabsStore";
import { useUiStore } from "../../store/useUiStore";
import { getPlural, getString } from "../i18n/index";
import { planDuplicateClose } from "./tabDuplicates";
import { closeTabWithPlayback } from "./tabPlayback";

/**
 * Closes every tab showing the same page as another tab. The copy that stays
 * takes over the player and any paused video first, so nothing stops playing.
 */
export function closeDuplicateTabs(): ClosedTab[] {
  const state = useTabsStore.getState();
  const { keeperOf } = planDuplicateClose(state.tabs, state);
  if (keeperOf.size === 0) return [];

  const ownerKeeper = state.playerTabId ? keeperOf.get(state.playerTabId) : undefined;
  if (ownerKeeper) state.setPlayerTab(ownerKeeper);
  const handedOver = new Set<string>();
  for (const [closing, keeper] of keeperOf) {
    const video = state.parked[closing];
    const now = useTabsStore.getState();
    if (!video || now.parked[keeper] || now.playerTabId === keeper) continue;
    now.park(keeper, video);
    handedOver.add(closing);
  }

  const closed = state.tabs.flatMap((tab, position): ClosedTab[] => {
    if (!keeperOf.has(tab.id)) return [];
    const parked = handedOver.has(tab.id) ? undefined : state.parked[tab.id];
    const stack = state.stacks.find((candidate) => candidate.id === tab.stackId);
    const stackMates = stack ? state.tabs.filter((mate) => mate.stackId === stack.id && mate.id !== tab.id).map((mate) => mate.id) : undefined;
    return [{ tab, position, title: state.titles[tab.id], parked, stack, stackMates }];
  });
  for (const { tab } of closed) closeTabWithPlayback(tab.id);
  return closed;
}

/** Closes the duplicates and says how many went, with an Undo that brings them all back. */
export function closeDuplicateTabsWithUndo(): void {
  const closed = closeDuplicateTabs();
  if (closed.length === 0) return;
  useUiStore.getState().showToast({
    message: getPlural("tabs_closed_duplicates", closed.length),
    actions: [{ label: getString("undo"), onSelect: () => useTabsStore.getState().reinsertClosedTabs(closed) }],
  });
}
