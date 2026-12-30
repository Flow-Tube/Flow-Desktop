import { create } from "zustand";
import { useTabsStore } from "./useTabsStore";

/** What a tab's page looked like when it was last seen. `path` is the page it was taken of. */
interface TabSnapshot {
  path: string;
  url: string;
}

interface TabSnapshotState {
  /** By tab, in memory only. */
  pages: Record<string, TabSnapshot>;
  keep: (tabId: string, path: string, picture: Blob) => void;
}

/** About 1 MB of small pictures; past it the ones taken longest ago go. */
export const MAX_SNAPSHOTS = 30;

export const useTabSnapshotStore = create<TabSnapshotState>((set, get) => ({
  pages: {},
  keep: (tabId, path, picture) => {
    const { [tabId]: replaced, ...others } = get().pages;
    if (replaced) URL.revokeObjectURL(replaced.url);
    const pages = [...Object.entries(others), [tabId, { path, url: URL.createObjectURL(picture) }] as const];
    for (const [, dropped] of pages.splice(0, pages.length - MAX_SNAPSHOTS)) URL.revokeObjectURL(dropped.url);
    set({ pages: Object.fromEntries(pages) });
  },
}));

useTabsStore.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const { pages } = useTabSnapshotStore.getState();
  const open = new Set(state.tabs.map((tab) => tab.id));
  const closed = Object.keys(pages).filter((id) => !open.has(id));
  if (closed.length === 0) return;
  for (const id of closed) URL.revokeObjectURL(pages[id]!.url);
  useTabSnapshotStore.setState({ pages: Object.fromEntries(Object.entries(pages).filter(([id]) => open.has(id))) });
});
