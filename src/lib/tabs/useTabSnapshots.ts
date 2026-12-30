import { useEffect } from "react";
import { createPath } from "react-router-dom";
import { useTabSnapshotStore } from "../../store/useTabSnapshotStore";
import { activeTab, useTabsStore } from "../../store/useTabsStore";
import { takePageSnapshot, type PageArea } from "../api/pageSnapshot";
import { currentEntry } from "./tabHistory";
import { useTabLayout } from "./tabLayout";
import { useTabsEnabled } from "./tabsEnabled";

/** Once soon, for a page that is left right away, and once when it has loaded what it opens on. */
export const SNAPSHOT_DELAYS_MS = [500, 2_500];

/** Everything under the top bars, as the tab shows it. */
function pageArea(): PageArea | null {
  const page = Array.from(document.querySelectorAll("main")).find((main) => main.checkVisibility?.() ?? true);
  const top = page ? page.getBoundingClientRect().top / window.innerHeight : 0;
  return page && top >= 0 && top < 1 ? { left: 0, top, width: 1, height: 1 - top } : null;
}

function shownPage(): { id: string; path: string } {
  const tab = activeTab(useTabsStore.getState());
  return { id: tab.id, path: createPath(currentEntry(tab)) };
}

let taking = false;

/** Pictures the page in front, the only one there is to draw. */
export async function snapshotActiveTab(): Promise<void> {
  if (taking || document.hidden) return;
  const area = pageArea();
  if (!area) return;
  const before = shownPage();
  taking = true;
  try {
    const picture = await takePageSnapshot(area);
    const after = shownPage();
    // The page may have changed while it was drawn, and the picture could be of either.
    if (picture && before.id === after.id && before.path === after.path) {
      useTabSnapshotStore.getState().keep(before.id, before.path, picture);
    }
  } catch (error) {
    console.warn("Failed to take a picture of the page", error);
  } finally {
    taking = false;
  }
}

/** A covered window may draw nothing, so a page still without a picture gets it on the way back. */
function catchUp(): void {
  const { id, path } = shownPage();
  if (useTabSnapshotStore.getState().pages[id]?.path !== path) void snapshotActiveTab();
}

/**
 * Keeps a picture of every tab's page for the tab bar's hover cards. It runs with a single tab
 * too, before there is a bar: that page is the first to be left behind.
 */
export function useTabSnapshots(): void {
  const inBar = useTabLayout() === "horizontal";
  const enabled = useTabsEnabled() && inBar;
  const page = useTabsStore((s) => `${s.activeId} ${createPath(currentEntry(activeTab(s)))}`);

  useEffect(() => {
    if (!enabled) return;
    const timers = SNAPSHOT_DELAYS_MS.map((delay) => setTimeout(() => void snapshotActiveTab(), delay));
    return () => timers.forEach(clearTimeout);
  }, [enabled, page]);

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("focus", catchUp);
    document.addEventListener("visibilitychange", catchUp);
    return () => {
      window.removeEventListener("focus", catchUp);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, [enabled]);
}
