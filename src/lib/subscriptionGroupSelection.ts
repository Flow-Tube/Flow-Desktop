import type { SubscriptionGroup } from "../store/useSubscriptionStore";

/** The Ungrouped chip's selection value, as Flow for Android keeps it. No typed group name holds a NUL. */
export const UNGROUPED_GROUP_KEY = "\u0000ungrouped";

/** Subscribed channels that are in no group, in subscription order. */
export function ungroupedChannelIds(subscribedIds: readonly string[], groups: readonly SubscriptionGroup[]): string[] {
  const grouped = new Set(groups.flatMap((group) => group.channelIds));
  return subscribedIds.filter((id) => !grouped.has(id));
}

/**
 * The group a saved selection stands for: a real group by name, or the channels in no group
 * for the Ungrouped chip. Null for All, a group that no longer exists, and an Ungrouped chip
 * that is not shown.
 */
export function selectedSubscriptionGroup(
  selected: string | null,
  groups: readonly SubscriptionGroup[],
  ungroupedIds: readonly string[] | null,
): SubscriptionGroup | null {
  if (!selected) return null;
  if (selected === UNGROUPED_GROUP_KEY) {
    return ungroupedIds ? { name: UNGROUPED_GROUP_KEY, channelIds: [...ungroupedIds], sortOrder: groups.length } : null;
  }
  return groups.find((group) => group.name === selected) ?? null;
}
