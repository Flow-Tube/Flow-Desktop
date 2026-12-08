import type { TabEntry } from "./tabHistory";

/**
 * The history state a side rail link carries. Its page opens where it was last left in this tab,
 * as each of Flow for Android's tabs keeps its own place (#912).
 */
export const RAIL_RETURN = { railReturn: true } as const;

export function isRailReturn(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { railReturn?: unknown }).railReturn === true;
}

/** The key of the tab's latest entry for `path` before the one at `index`, or null. */
export function lastVisitKey(entries: readonly TabEntry[], index: number, path: string): string | null {
  for (let at = Math.min(index, entries.length) - 1; at >= 0; at--) {
    const entry = entries[at]!;
    if (entry.pathname + entry.search === path) return entry.key;
  }
  return null;
}
