import { useCallback, useMemo } from "react";
import { SETTINGS } from "./settings/schema";
import { deleteFeed, moveFeed, parseSavedFeeds, saveFeed, savedFeedsToStorage, togglePinnedFeed, type SavedFeed } from "./subscriptionSavedFeeds";
import type { TagFilter } from "./subscriptionTagFilter";
import { setSettingValue, useAppSettingsStore } from "../store/useAppSettingsStore";

const storedFeeds = () => parseSavedFeeds(useAppSettingsStore.getState().values[SETTINGS.SUBS_SAVED_FEEDS]);

const writeFeeds = (feeds: SavedFeed[]) => void setSettingValue(SETTINGS.SUBS_SAVED_FEEDS, savedFeedsToStorage(feeds));

/** The viewer's saved feeds, with the actions that change them. */
export function useSavedFeeds() {
  const raw = useAppSettingsStore((state) => state.values[SETTINGS.SUBS_SAVED_FEEDS]);
  const feeds = useMemo(() => parseSavedFeeds(raw), [raw]);

  const save = useCallback((name: string, filter: TagFilter) => writeFeeds(saveFeed(storedFeeds(), name, filter)), []);
  const remove = useCallback((name: string) => writeFeeds(deleteFeed(storedFeeds(), name)), []);
  const togglePinned = useCallback((name: string) => writeFeeds(togglePinnedFeed(storedFeeds(), name)), []);
  const move = useCallback((from: number, to: number) => writeFeeds(moveFeed(storedFeeds(), from, to)), []);

  return { feeds, save, remove, togglePinned, move };
}
