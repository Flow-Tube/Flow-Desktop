const HIGHLIGHT_MS = 1600;

const findRow = (container: ParentNode | null | undefined, title: string) =>
  container?.querySelector<HTMLElement>(`[data-setting-title="${CSS.escape(title)}"]`) ?? null;

/** Whether the row titled `title` is on the page in `container`. */
export const hasSettingRow = (container: ParentNode | null | undefined, title: string): boolean =>
  findRow(container, title) !== null;

/**
 * Scrolls the row titled `title` inside `container` into view and flashes it, as when a search
 * result opens it. Given several titles, the first row on the page is the one shown. Returns a
 * cleanup for the effect that called it.
 */
export function highlightSettingRow(
  container: ParentNode | null | undefined,
  title: string | readonly string[],
  onDone?: () => void,
): () => void {
  const titles = typeof title === "string" ? [title] : title;
  const row = titles.map((t) => findRow(container, t)).find((found) => found !== null);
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
  /** The row to show, then the rows that reveal it, for when it isn't on the page. */
  settingTitle?: string | string[];
  settingGroup?: string;
}
