import { useCallback, useMemo } from "react";
import { SETTINGS } from "./settings/schema";
import { filterToStorage, parseTagFilter, renameTerm } from "./subscriptionTagFilter";
import { deleteTag, moveTag, parseTags, saveTag, tagChannel, tagsToStorage, type ChannelTag } from "./subscriptionTags";
import { setSettingValue, useAppSettingsStore } from "../store/useAppSettingsStore";

const storedTags = () => parseTags(useAppSettingsStore.getState().values[SETTINGS.SUBS_TAGS]);

const writeTags = (tags: ChannelTag[]) => setSettingValue(SETTINGS.SUBS_TAGS, tagsToStorage(tags));

/** Keeps the feed's filter on a tag that was renamed, and off one that was deleted. */
function followTag(oldName: string, name: string | null) {
  const filter = parseTagFilter(useAppSettingsStore.getState().values[SETTINGS.SUBS_TAG_FILTER]);
  const next = renameTerm(filter, "tag", oldName, name);
  if (next !== filter) void setSettingValue(SETTINGS.SUBS_TAG_FILTER, filterToStorage(next));
}

/**
 * The viewer's channel tags, with the actions that change them. Each change shows at once and is
 * undone if it can't be saved.
 */
export function useChannelTags() {
  const raw = useAppSettingsStore((state) => state.values[SETTINGS.SUBS_TAGS]);
  const tags = useMemo(() => parseTags(raw), [raw]);

  /** Makes a tag when `oldName` is null, otherwise renames it and sets its channels. */
  const save = useCallback(async (oldName: string | null, name: string, channelIds: string[]) => {
    const saved = await writeTags(saveTag(storedTags(), oldName, name, channelIds));
    if (saved && oldName !== null && oldName !== name.trim()) followTag(oldName, name.trim());
  }, []);

  const remove = useCallback(async (name: string) => {
    if (await writeTags(deleteTag(storedTags(), name))) followTag(name, null);
  }, []);

  const move = useCallback((from: number, to: number) => {
    void writeTags(moveTag(storedTags(), from, to));
  }, []);

  const setChannelTagged = useCallback((name: string, channelId: string, on: boolean) => {
    void writeTags(tagChannel(storedTags(), name, channelId, on));
  }, []);

  return { tags, save, remove, move, setChannelTagged };
}
