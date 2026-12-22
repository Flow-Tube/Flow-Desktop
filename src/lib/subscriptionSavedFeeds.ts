import { filterToStorage, parseTagFilter, renameTerm, type FilterTerm, type TagFilter } from "./subscriptionTagFilter";

/** A tag filter the viewer named, shown as a chip and, when pinned, in the side rail. */
export interface SavedFeed {
  name: string;
  filter: TagFilter;
  pinned: boolean;
}

/** The stored feeds, in their order. Anything unreadable is dropped; of two feeds with one name the first stays. */
export function parseSavedFeeds(raw: string | undefined): SavedFeed[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  return parsed.flatMap((entry): SavedFeed[] => {
    if (typeof entry !== "object" || entry === null || typeof entry.name !== "string") return [];
    const name = entry.name.trim();
    if (!name || seen.has(name)) return [];
    seen.add(name);
    return [{ name, filter: parseTagFilter(JSON.stringify(entry.filter ?? {})), pinned: entry.pinned === true }];
  });
}

export const savedFeedsToStorage = (feeds: readonly SavedFeed[]): string => (feeds.length > 0 ? JSON.stringify(feeds) : "");

/** The feeds with `name` set to `filter`: in place when it exists, otherwise last. */
export function saveFeed(feeds: readonly SavedFeed[], name: string, filter: TagFilter): SavedFeed[] {
  const trimmed = name.trim();
  if (!trimmed) return [...feeds];
  const at = feeds.findIndex((feed) => feed.name === trimmed);
  if (at < 0) return [...feeds, { name: trimmed, filter, pinned: false }];
  return feeds.map((feed, index) => (index === at ? { ...feed, filter } : feed));
}

export const deleteFeed = (feeds: readonly SavedFeed[], name: string): SavedFeed[] => feeds.filter((feed) => feed.name !== name);

export const togglePinnedFeed = (feeds: readonly SavedFeed[], name: string): SavedFeed[] =>
  feeds.map((feed) => (feed.name === name ? { ...feed, pinned: !feed.pinned } : feed));

/** The feeds with the one at `from` moved to `to`. */
export function moveFeed(feeds: readonly SavedFeed[], from: number, to: number): SavedFeed[] {
  const next = [...feeds];
  const [moved] = next.splice(from, 1);
  if (!moved) return [...feeds];
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

/** The feeds after a tag or group was renamed, or removed when `name` is null. */
export function renameInFeeds(feeds: readonly SavedFeed[], kind: FilterTerm["kind"], oldName: string, name: string | null): SavedFeed[] {
  return feeds.map((feed) => {
    const filter = renameTerm(feed.filter, kind, oldName, name);
    return filter === feed.filter ? feed : { ...feed, filter };
  });
}

/** The saved feed the filter is, if any. */
export function feedOfFilter(feeds: readonly SavedFeed[], filter: TagFilter): SavedFeed | null {
  const stored = filterToStorage(filter);
  return stored ? feeds.find((feed) => filterToStorage(feed.filter) === stored) ?? null : null;
}
