import type { SubscriptionGroup } from "../store/useSubscriptionStore";

/** A group as the tree shows it. */
export interface GroupTreeRow {
  group: SubscriptionGroup;
  /** The group it shows under; null at the top level. */
  parent: string | null;
  depth: number;
  hasSubgroups: boolean;
}

/**
 * The group each one shows under. Devices sync groups one by one, so a parent can be gone, and two
 * moves made apart can put groups inside each other. A group whose parent is gone shows at the top
 * level, and of a loop the name that sorts first does, on every device.
 */
function shownParents(groups: readonly SubscriptionGroup[]): Map<string, string | null> {
  const names = new Set(groups.map((group) => group.name));
  const parents = new Map(
    groups.map(({ name, parent }) => [name, parent && parent !== name && names.has(parent) ? parent : null]),
  );
  const settled = new Set<string>();
  for (const { name } of groups) {
    const path: string[] = [];
    let at: string | null = name;
    while (at !== null && !settled.has(at)) {
      const start = path.indexOf(at);
      if (start >= 0) {
        parents.set(path.slice(start).reduce((first, other) => (other < first ? other : first)), null);
        break;
      }
      path.push(at);
      at = parents.get(at) ?? null;
    }
    path.forEach((seen) => settled.add(seen));
  }
  return parents;
}

/** The groups as a tree read top to bottom: each one followed by its subgroups, in their saved order. */
export function groupTree(groups: readonly SubscriptionGroup[]): GroupTreeRow[] {
  const parents = shownParents(groups);
  const under = new Map<string | null, SubscriptionGroup[]>();
  for (const group of [...groups].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const parent = parents.get(group.name) ?? null;
    under.set(parent, [...(under.get(parent) ?? []), group]);
  }
  const rowsUnder = (parent: string | null, depth: number): GroupTreeRow[] =>
    (under.get(parent) ?? []).flatMap((group) => [
      { group, parent, depth, hasSubgroups: under.has(group.name) },
      ...rowsUnder(group.name, depth + 1),
    ]);
  return rowsUnder(null, 0);
}

/** The rows of `name` and everything inside it. */
export function branchOf(rows: readonly GroupTreeRow[], name: string): GroupTreeRow[] {
  const start = rows.findIndex((row) => row.group.name === name);
  const root = rows[start];
  if (!root) return [];
  const end = rows.findIndex((row, index) => index > start && row.depth <= root.depth);
  return rows.slice(start, end < 0 ? undefined : end);
}

/** The rows left when the groups in `closed` hide what is inside them. */
export function openRows(rows: readonly GroupTreeRow[], closed: ReadonlySet<string>): GroupTreeRow[] {
  const hidden = new Set([...closed].flatMap((name) => branchOf(rows, name).slice(1)));
  return rows.filter((row) => !hidden.has(row));
}

/** Where a group goes: inside `parent`, or at the top level, right after `after` or first. */
export interface GroupPlace {
  parent: string | null;
  after: string | null;
}

/** The groups with `name` moved to `place`, or unchanged if that is inside itself. */
export function placeGroup(groups: readonly SubscriptionGroup[], name: string, place: GroupPlace): SubscriptionGroup[] {
  const rows = groupTree(groups);
  const moved = rows.find((row) => row.group.name === name)?.group;
  const { parent, after } = place;
  if (!moved || (parent !== null && branchOf(rows, name).some((row) => row.group.name === parent))) return [...groups];

  const { parent: _old, ...rest } = moved;
  const others = rows.filter((row) => row.group !== moved).map((row) => row.group);
  const at = after === null ? 0 : others.findIndex((group) => group.name === after) + 1;
  others.splice(at, 0, parent === null ? rest : { ...rest, parent });
  return inTreeOrder(others.map((group, sortOrder) => ({ ...group, sortOrder })));
}

/** The groups with `name` moved to the end of `parent`'s, or of the top level. */
export function placeGroupLast(groups: readonly SubscriptionGroup[], name: string, parent: string | null): SubscriptionGroup[] {
  const beside = groupTree(groups).filter((row) => row.parent === parent && row.group.name !== name);
  return placeGroup(groups, name, { parent, after: beside[beside.length - 1]?.group.name ?? null });
}

/** A group's name after the names of the groups it is inside, such as "Science / Physics". */
export function groupPath(rows: readonly GroupTreeRow[], name: string): string[] {
  const row = rows.find((other) => other.group.name === name);
  return row ? [...(row.parent === null ? [] : groupPath(rows, row.parent)), name] : [];
}

/** Numbers the groups as the tree reads, so an app that lists them flat keeps subgroups together. */
export function inTreeOrder(groups: readonly SubscriptionGroup[]): SubscriptionGroup[] {
  return groupTree(groups).map(({ group }, sortOrder) => ({ ...group, sortOrder }));
}

/** One step up or down among the groups beside it; null at either end. */
export function stepPlace(rows: readonly GroupTreeRow[], name: string, direction: -1 | 1): GroupPlace | null {
  const row = rows.find((other) => other.group.name === name);
  if (!row) return null;
  const beside = rows.filter((other) => other.parent === row.parent).map((other) => other.group.name);
  const to = beside.indexOf(name) + direction;
  if (to < 0 || to >= beside.length) return null;
  return { parent: row.parent, after: beside[direction === 1 ? to : to - 1] ?? null };
}

/**
 * Where a drag would put a group. `rows` are the rows on screen without what is inside the dragged
 * group, `to` is the row it is over, and `shift` how many levels it was pulled in or out.
 */
export function dragPlace(
  rows: readonly GroupTreeRow[],
  from: number,
  to: number,
  shift: number,
): (GroupPlace & { depth: number }) | null {
  const dragged = rows[from];
  if (!dragged) return null;
  const order = rows.filter((_, index) => index !== from);
  const above = order[to - 1];
  const deepest = above ? above.depth + 1 : 0;
  // Never shallower than the row below, which would leave its parent.
  const shallowest = order[to]?.depth ?? 0;
  const depth = Math.max(shallowest, Math.min(deepest, dragged.depth + shift));

  const before = order.slice(0, to).reverse();
  const parent = depth === 0 ? null : before.find((row) => row.depth === depth - 1)?.group.name ?? null;
  const after = before.find((row) => row.parent === parent)?.group.name ?? null;
  return { parent, after, depth };
}

/** A line of the side rail's group tree: a group, a channel inside an open one, or a folder's Show more. */
export type RailRow =
  | { kind: "group"; group: SubscriptionGroup; depth: number; canOpen: boolean; open: boolean }
  | { kind: "channel"; channelId: string; group: string; depth: number }
  | { kind: "more"; group: string; depth: number; showingAll: boolean };

/**
 * The groups as the side rail lists them. An open group shows its subgroups, then its own channels
 * in `channelOrder`, the rail's order; channels no longer followed are left out. Past `limit`
 * channels a group shows a Show more line, unless it is in `unfolded`.
 */
export function railRows(
  groups: readonly SubscriptionGroup[],
  channelOrder: readonly string[],
  open: ReadonlySet<string>,
  unfolded: ReadonlySet<string>,
  limit: number,
): RailRow[] {
  const rank = new Map(channelOrder.map((id, index) => [id, index]));
  const rows = groupTree(groups);
  const walk = (parent: string | null, depth: number): RailRow[] =>
    rows
      .filter((row) => row.parent === parent)
      .flatMap(({ group, hasSubgroups }): RailRow[] => {
        const channels = [...new Set(group.channelIds)]
          .filter((id) => rank.has(id))
          .sort((a, b) => rank.get(a)! - rank.get(b)!);
        const canOpen = hasSubgroups || channels.length > 0;
        const isOpen = canOpen && open.has(group.name);
        const head: RailRow = { kind: "group", group, depth, canOpen, open: isOpen };
        if (!isOpen) return [head];
        const showingAll = unfolded.has(group.name);
        const shown = showingAll ? channels : channels.slice(0, limit);
        return [
          head,
          ...walk(group.name, depth + 1),
          ...shown.map((channelId): RailRow => ({ kind: "channel", channelId, group: group.name, depth: depth + 1 })),
          ...(channels.length > limit ? [{ kind: "more" as const, group: group.name, depth: depth + 1, showingAll }] : []),
        ];
      });
  return walk(null, 0);
}
