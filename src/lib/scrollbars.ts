import { useEffect } from "react";
import { SETTINGS } from "./settings/schema";
import { useBoolPref } from "./usePreference";

/**
 * WebKit keeps a scroller's bar at the width it was built with until the scroller is rebuilt,
 * which turning its vertical overflow off and on again does. Scroll positions are put back.
 */
function rebuildScrollers(root: HTMLElement): void {
  const scrollers = [...root.querySelectorAll<HTMLElement>("*")].filter((element) =>
    /auto|scroll/.test(getComputedStyle(element).overflowY),
  );
  for (const element of scrollers) {
    const { scrollTop, scrollLeft } = element;
    const inline = element.style.overflowY;
    element.style.overflowY = "hidden";
    void element.offsetWidth;
    element.style.overflowY = inline;
    element.scrollTop = scrollTop;
    element.scrollLeft = scrollLeft;
  }
}

/** Marks the page for App.css's scrollbar rules, which keep bars zero-wide unless the setting is on. */
export function applyScrollbars(root: HTMLElement, shown: boolean): void {
  if ((root.dataset.scrollbars === "shown") === shown) return;
  if (shown) root.dataset.scrollbars = "shown";
  else delete root.dataset.scrollbars;
  rebuildScrollers(root);
}

/** Follows Settings > Appearance > Show scrollbars. */
export function useScrollbars(): void {
  const [shown] = useBoolPref(SETTINGS.SHOW_SCROLLBARS, false);
  useEffect(() => applyScrollbars(document.documentElement, shown), [shown]);
}
