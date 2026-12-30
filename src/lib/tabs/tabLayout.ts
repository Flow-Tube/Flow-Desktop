import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useTabsStore } from "../../store/useTabsStore";
import { SETTINGS } from "../settings/schema";

/** Open tabs down the side rail, or in a bar under the top bar (#1189). */
export type TabLayout = "vertical" | "horizontal";

export function useTabLayout(): TabLayout {
  return useAppSettingsStore((state) => (state.values[SETTINGS.TAB_LAYOUT] === "horizontal" ? "horizontal" : "vertical"));
}

/** Where the open tabs show, or null while the window has a single tab, which needs no list. */
export function useShownTabLayout(): TabLayout | null {
  const layout = useTabLayout();
  const several = useTabsStore((state) => state.tabs.length > 1);
  return several ? layout : null;
}
