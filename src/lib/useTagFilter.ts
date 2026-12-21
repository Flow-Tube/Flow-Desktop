import { useCallback, useMemo } from "react";
import { SETTINGS } from "./settings/schema";
import { parseSavedFeeds, renameInFeeds, savedFeedsToStorage } from "./subscriptionSavedFeeds";
import { EMPTY_FILTER, filterToStorage, parseTagFilter, renameTerm, roleOf, withRole, type FilterTerm, type TagFilter } from "./subscriptionTagFilter";
import { setSettingValue, useAppSettingsStore } from "../store/useAppSettingsStore";

/** Keeps the feed's filter and the saved feeds on a tag or group that was renamed, and drops one that was deleted (`name` null). */
export function followRename(kind: FilterTerm["kind"], oldName: string, name: string | null) {
  const { values } = useAppSettingsStore.getState();
  const filter = parseTagFilter(values[SETTINGS.SUBS_TAG_FILTER]);
  const next = renameTerm(filter, kind, oldName, name);
  if (next !== filter) void setSettingValue(SETTINGS.SUBS_TAG_FILTER, filterToStorage(next));
  const feeds = parseSavedFeeds(values[SETTINGS.SUBS_SAVED_FEEDS]);
  const renamed = renameInFeeds(feeds, kind, oldName, name);
  if (renamed.some((feed, index) => feed !== feeds[index])) void setSettingValue(SETTINGS.SUBS_SAVED_FEEDS, savedFeedsToStorage(renamed));
}

/** The tags and groups the Subscriptions feed is filtered by, remembered per profile like the picked group. */
export function useTagFilter() {
  const raw = useAppSettingsStore((state) => state.values[SETTINGS.SUBS_TAG_FILTER] ?? "");
  const filter = useMemo(() => parseTagFilter(raw), [raw]);

  const setFilter = useCallback((next: TagFilter) => {
    void setSettingValue(SETTINGS.SUBS_TAG_FILTER, filterToStorage(next));
  }, []);

  /** Shows only `term`'s channels, or everything again when it already was the whole filter. */
  const pickOnly = useCallback((term: FilterTerm) => {
    const only = withRole(EMPTY_FILTER, term, "any");
    setFilter(filterToStorage(filter) === filterToStorage(only) ? EMPTY_FILTER : only);
  }, [filter, setFilter]);

  /** Adds `term` to the Any terms, or takes it out of whichever role it had. */
  const toggleAny = useCallback((term: FilterTerm) => {
    setFilter(withRole(filter, term, roleOf(filter, term) ? null : "any"));
  }, [filter, setFilter]);

  return { raw, filter, setFilter, pickOnly, toggleAny };
}
