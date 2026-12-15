const HIGHLIGHT_MS = 1600;

/**
 * Scrolls the row titled `title` inside `container` into view and flashes it, as when a search
 * result opens it. Returns a cleanup for the effect that called it.
 */
export function highlightSettingRow(container: ParentNode | null | undefined, title: string, onDone?: () => void): () => void {
  const row = container?.querySelector<HTMLElement>(`[data-setting-title="${CSS.escape(title)}"]`);
  row?.scrollIntoView({ block: "center" });
  row?.classList.add("setting-row-highlight");
  const timer = window.setTimeout(() => {
    row?.classList.remove("setting-row-highlight");
    onDone?.();
  }, HIGHLIGHT_MS);
  return () => window.clearTimeout(timer);
}

/** Scrolls the group marked `group` inside `container` to the top of the view. */
export function scrollToSettingGroup(container: ParentNode | null | undefined, group: string): void {
  container?.querySelector<HTMLElement>(`[data-setting-group="${CSS.escape(group)}"]`)?.scrollIntoView({ block: "start" });
}

/** The route state that opens the Extensions page on one of its rows or groups. */
export interface SettingRowRouteState {
  settingTitle?: string;
  settingGroup?: string;
}
