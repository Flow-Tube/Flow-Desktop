import { confirmAction } from "./dialogs";
import { getString } from "./i18n/index";
import { useSearchHistoryStore, useTitleSearchHistoryStore } from "../store/useSearchHistoryStore";

/**
 * Clears saved searches once the user says yes: one list beside its recent searches, or both from
 * Settings. The same question wherever Clear sits,
 * since a misclick beside the recent searches would otherwise lose them all with their filters.
 */
export async function clearSearchHistoryAfterAsking(which: "youtube" | "titles" | "all" = "all"): Promise<boolean> {
  const confirmed = await confirmAction({
    title: getString("settings_clear_search_history"),
    message: getString("settings_clear_search_history_confirm"),
    confirmLabel: getString("clear"),
    destructive: true,
  });
  if (confirmed) {
    if (which !== "youtube") useTitleSearchHistoryStore.getState().clear();
    if (which !== "titles") useSearchHistoryStore.getState().clear();
  }
  return confirmed;
}
