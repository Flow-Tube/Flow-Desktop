import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import { showsGroups, showsTags, type OrganizeMode } from "./subscriptionOrganizeMode";
import { filterChannels, isEmptyFilter, type TagFilter } from "./subscriptionTagFilter";
import type { ChannelTag } from "./subscriptionTags";

/** The name the feed's scope carries while a tag filter picks it. No typed name holds a NUL. */
export const TAG_FILTER_SCOPE = "\u0000tags";

interface ScopeInput {
  mode: OrganizeMode;
  /** The picked group chip, with its subgroups' channels, or null for All. */
  selectedGroup: SubscriptionGroup | null;
  filter: TagFilter;
  tags: readonly ChannelTag[];
  groups: readonly SubscriptionGroup[];
  subscribedIds: readonly string[];
}

/**
 * Whose videos Subscriptions shows: the picked group, the channels the tag filter keeps, or with
 * both on, the filter's channels inside the picked group. Null shows every channel.
 */
export function subscriptionScope({ mode, selectedGroup, filter, tags, groups, subscribedIds }: ScopeInput): SubscriptionGroup | null {
  const group = showsGroups(mode) ? selectedGroup : null;
  if (!showsTags(mode) || isEmptyFilter(filter)) return group;
  // With groups hidden, a group in a filter asks nothing.
  const channelIds = filterChannels(filter, { tags, groups: showsGroups(mode) ? groups : [] }, group?.channelIds ?? subscribedIds);
  return { name: group?.name ?? TAG_FILTER_SCOPE, channelIds, sortOrder: group?.sortOrder ?? groups.length };
}
