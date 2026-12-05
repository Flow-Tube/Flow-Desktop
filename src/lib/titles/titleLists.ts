import type { ListItem } from "../api/titleLists";
import type { TitleKind } from "../api/titles";
import { titleIdOf } from "./titleCardActions";
import { sortedWatchlist, type WatchlistKind, type WatchlistOrder } from "./watchlist";

/** A list's own order, or one of the Library's. */
export type ListOrder = "manual" | WatchlistOrder;

/** What a card shows of a title, as a list keeps it. */
export function listItemOf(item: { kind: TitleKind; tmdb: number; title: string; year: number | null; poster: string | null }): ListItem {
  return { id: titleIdOf(item), kind: item.kind, tmdb: item.tmdb, title: item.title, year: item.year, poster: item.poster, addedAt: 0 };
}

export function sortedList(items: ListItem[], kind: WatchlistKind, order: ListOrder): ListItem[] {
  if (order !== "manual") return sortedWatchlist(items, kind, order);
  return kind === "all" ? items : items.filter((item) => item.kind === kind);
}

/** Dragging works only on the whole list in its own order, where a move means one thing. */
export const canReorder = (kind: WatchlistKind, order: ListOrder) => kind === "all" && order === "manual";

/** The list with one item moved from one place to another. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(to, 0, moved);
  return next;
}
