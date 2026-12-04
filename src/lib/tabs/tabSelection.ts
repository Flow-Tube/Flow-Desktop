import { IS_MACOS_RUNTIME } from "../platform";

export interface TabSelection {
  ids: ReadonlySet<string>;
  /** Where a Shift-click range starts. */
  anchor: string | null;
}

export type SelectIntent = "plain" | "toggle" | "range";

export const EMPTY_SELECTION: TabSelection = { ids: new Set(), anchor: null };

interface ModifierLike {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** Cmd-click (Ctrl-click off macOS, where Ctrl-click is a right-click) picks a tab; Shift-click picks a run. */
export function selectIntent(event: ModifierLike, isMac = IS_MACOS_RUNTIME): SelectIntent {
  if (event.shiftKey) return "range";
  return (isMac ? event.metaKey : event.ctrlKey) ? "toggle" : "plain";
}

/**
 * The selection after a click on `id`. Picking starts from the tab you are on,
 * as in a browser, so one Cmd-click already selects two tabs.
 */
export function nextSelection(
  current: TabSelection,
  id: string,
  intent: SelectIntent,
  order: readonly string[],
  activeId: string,
): TabSelection {
  if (intent === "plain") return EMPTY_SELECTION;
  if (intent === "range") {
    const from = order.indexOf(current.anchor ?? activeId);
    const to = order.indexOf(id);
    if (from < 0 || to < 0) return { ids: new Set([id]), anchor: id };
    const [start, end] = from <= to ? [from, to] : [to, from];
    return { ids: new Set(order.slice(start, end + 1)), anchor: current.anchor ?? activeId };
  }
  const ids = new Set(current.ids.size === 0 && id !== activeId ? [activeId] : current.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

/** Drops tabs that have closed; an emptied selection is the empty one. */
export function pruneSelection(current: TabSelection, open: readonly string[]): TabSelection {
  if (current.ids.size === 0) return current;
  const ids = new Set([...current.ids].filter((id) => open.includes(id)));
  if (ids.size === current.ids.size) return current;
  if (ids.size === 0) return EMPTY_SELECTION;
  return { ids, anchor: current.anchor && ids.has(current.anchor) ? current.anchor : null };
}

/** The tabs a menu opened on `id` acts on: the selection when `id` is in it, otherwise just `id`. */
export function menuTargets(selection: TabSelection, id: string, order: readonly string[]): string[] {
  if (!selection.ids.has(id)) return [id];
  return order.filter((candidate) => selection.ids.has(candidate));
}
