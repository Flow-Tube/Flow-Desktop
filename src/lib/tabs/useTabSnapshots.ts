import { useEffect, type RefObject } from "react";
import { useTabSnapshotStore } from "../../store/useTabSnapshotStore";
import { activeTab, useTabsStore } from "../../store/useTabsStore";
import { takePageSnapshot, type PageArea } from "../api/pageSnapshot";
import { currentEntry } from "./tabHistory";

/** Time for a page to load what it opens on. */
export const SETTLE_MS = 2_000;

/** Everything under the top bars, as the tab shows it. */
function pageArea(): PageArea | null {
  const page = Array.from(document.querySelectorAll("main")).find((main) => main.checkVisibility?.() ?? true);
  const top = page ? page.getBoundingClientRect().top / window.innerHeight : 0;
  return page && top >= 0 && top < 1 ? { left: 0, top, width: 1, height: 1 - top } : null;
}

let taking = false;

async function takeActiveTab(): Promise<void> {
  if (taking || document.hidden) return;
  const area = pageArea();
  if (!area) return;
  const shown = () => {
    const tab = activeTab(useTabsStore.getState());
    return { id: tab.id, key: currentEntry(tab).key };
  };
  const before = shown();
  taking = true;
  try {
    const picture = await takePageSnapshot(area);
    const after = shown();
    // The page may have changed while it was drawn, and the picture could be of either.
    if (picture && before.id === after.id && before.key === after.key) {
      useTabSnapshotStore.getState().keep(before.id, before.key, picture);
    }
  } catch (error) {
    console.warn("Failed to take a picture of the page", error);
  } finally {
    taking = false;
  }
}

/**
 * Pictures of the open tabs' pages for their hover cards. Only the page in front can be drawn, so
 * it is taken once after it settled, and again as the pointer reaches `bar`, on its way to another.
 */
export function useTabSnapshots(bar: RefObject<HTMLElement | null>): void {
  const pageKey = useTabsStore((s) => currentEntry(activeTab(s)).key);

  useEffect(() => {
    const timer = setTimeout(() => void takeActiveTab(), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [pageKey]);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const onEnter = () => void takeActiveTab();
    element.addEventListener("pointerenter", onEnter);
    return () => element.removeEventListener("pointerenter", onEnter);
  }, [bar]);
}
