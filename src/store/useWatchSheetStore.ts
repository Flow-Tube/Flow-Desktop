import { useEffect, useState } from "react";
import { create } from "zustand";
import type { SettingsPane } from "../components/player/PlayerSettingsMenu";

export type WatchSheetKind = "none" | "description" | "settings" | "sleep" | "playon" | "chapters" | "transcript";

export const FLOW_TOGGLE_STATS_EVENT = "flow-toggle-stats-for-nerds";

interface WatchSheetState {
  activeSheet: WatchSheetKind;
  settingsPane: SettingsPane;
  openSheet: (sheet: Exclude<WatchSheetKind, "none">, pane?: SettingsPane) => void;
  toggleSheet: (sheet: Exclude<WatchSheetKind, "none">, pane?: SettingsPane) => void;
  setSettingsPane: (pane: SettingsPane) => void;
  closeSheet: () => void;
}

/**
 * Single mutually-exclusive bottom sheet state for mobile Watch pages (`description`, `settings`,
 * `sleep`, `playon`, `chapters`, `transcript`). Opening one immediately replaces any other, so closing the current sheet closes
 * everything cleanly (never revealing a previously-open sheet underneath).
 */
export const useWatchSheetStore = create<WatchSheetState>((set, get) => ({
  activeSheet: "none",
  settingsPane: "root",
  openSheet: (sheet, pane = "root") =>
    set({
      activeSheet: sheet,
      settingsPane: sheet === "settings" ? pane : sheet === "sleep" ? "sleep" : "root",
    }),
  toggleSheet: (sheet, pane = "root") => {
    const current = get();
    if (current.activeSheet === sheet && (sheet !== "settings" || current.settingsPane === pane)) {
      set({ activeSheet: "none", settingsPane: "root" });
    } else {
      set({
        activeSheet: sheet,
        settingsPane: sheet === "settings" ? pane : sheet === "sleep" ? "sleep" : "root",
      });
    }
  },
  setSettingsPane: (settingsPane) => set({ settingsPane }),
  closeSheet: () => set({ activeSheet: "none", settingsPane: "root" }),
}));

/**
 * Measures the bottom edge (in px from viewport top) of `#flow-player-root` so Watch bottom
 * sheets dock directly underneath the video player, matching Flow for Android.
 */
export function useVideoBottomPx(active: boolean): number {
  const [bottom, setBottom] = useState(0);

  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const measure = () => {
      const root = document.getElementById("flow-player-root");
      if (!root) return;
      const rect = root.getBoundingClientRect();
      if (rect.height > 40 && rect.bottom < window.innerHeight - 200) {
        setBottom(Math.round(rect.bottom));
      } else {
        // Fullscreen or tall portrait video: fall back to a comfortable 35% top offset.
        setBottom(Math.round(window.innerHeight * 0.35));
      }
    };
    measure();
    const root = document.getElementById("flow-player-root");
    const observer = root && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (root) observer?.observe(root);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, [active]);

  return bottom;
}
