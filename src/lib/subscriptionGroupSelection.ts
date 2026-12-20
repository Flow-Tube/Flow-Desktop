import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import { branchOf, groupPath, groupTree, type GroupTreeRow } from "./subscriptionGroupTree";

/** The Ungrouped chip's selection value, as Flow for Android keeps it. No typed group name holds a NUL. */
export const UNGROUPED_GROUP_KEY = "\u0000ungrouped";

/** Subscribed channels that are in no group, in subscription order. */
export function ungroupedChannelIds(subscribedIds: readonly string[], groups: readonly SubscriptionGroup[]): string[] {
  const grouped = new Set(groups.flatMap((group) => group.channelIds));
  return subscribedIds.filter((id) => !grouped.has(id));
}

/**
 * The group a saved selection stands for: a real group by name, with the channels of every group
 * inside it, or the channels in no group for the Ungrouped chip. Null for All, a group that no longer exists, and an Ungrouped chip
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
  const branch = branchOf(groupTree(groups), selected).map((row) => row.group);
  const [group] = branch;
  if (!group || branch.length === 1) return group ?? null;
  return { ...group, channelIds: [...new Set(branch.flatMap((inside) => inside.channelIds))] };
}

/** A line of chips under the top-level groups: what is directly inside `parent`, with the picked one if any. */
export interface SubgroupChips {
  parent: string;
  names: string[];
  active: string | null;
}

/** The top-level group a selection is in, and a line of chips for each level below it that has groups. */
export function subgroupChips(rows: readonly GroupTreeRow[], selected: string | null): { top: string | null; levels: SubgroupChips[] } {
  const path = selected ? groupPath(rows, selected) : [];
  const levels = path.flatMap((parent, index) => {
    const names = rows.filter((row) => row.parent === parent).map((row) => row.group.name);
    return names.length > 0 ? [{ parent, names, active: path[index + 1] ?? null }] : [];
  });
  return { top: path[0] ?? null, levels };
}
