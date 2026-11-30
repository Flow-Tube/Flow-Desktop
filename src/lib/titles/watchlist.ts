import type { LibraryEntry } from "../api/titles";

export type WatchlistOrder = "added" | "title" | "year";
export type WatchlistKind = "all" | "movie" | "tv";

/** The watchlist with one kind kept, in the chosen order (newest first for dates). */
export function sortedWatchlist(entries: LibraryEntry[], kind: WatchlistKind, order: WatchlistOrder): LibraryEntry[] {
  const shown = kind === "all" ? [...entries] : entries.filter((entry) => entry.kind === kind);
  if (order === "title") return shown.sort((a, b) => a.title.localeCompare(b.title));
  if (order === "year") return shown.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  return shown.sort((a, b) => b.addedAt - a.addedAt);
}
