import type { TabHistory } from "./tabHistory";

/** A named, coloured group of tabs that sit together in the tab list and fold away as one. */
export interface TabStack {
  id: string;
  /** Empty until you name it; the rail then shows a placeholder. */
  name: string;
  /** One of the profile colour keys, or null for none. */
  color: string | null;
  collapsed: boolean;
}

export interface StackedTabs {
  tabs: TabHistory[];
  stacks: TabStack[];
}

export const STACK_NAME_MAX_LENGTH = 40;

export function createStackId(): string {
  return `stack-${Math.random().toString(36).slice(2, 10)}`;
}

function withoutStack(tab: TabHistory): TabHistory {
  if (tab.stackId === undefined) return tab;
  const { stackId: _removed, ...rest } = tab;
  return rest;
}

/**
 * Puts the list back in shape after any change: a stack's tabs sit together,
 * where its first tab is; a tab pointing at a missing stack leaves it; and a
 * stack with fewer than two tabs goes away, its last tab staying as a plain one.
 */
export function normalizeStacks({ tabs, stacks }: StackedTabs): StackedTabs {
  const known = new Set(stacks.map((stack) => stack.id));
  const counts = new Map<string, number>();
  for (const tab of tabs) {
    if (tab.stackId && known.has(tab.stackId)) counts.set(tab.stackId, (counts.get(tab.stackId) ?? 0) + 1);
  }
  const live = new Set([...counts].filter(([, count]) => count >= 2).map(([id]) => id));
  const cleaned = tabs.map((tab) => (tab.stackId && live.has(tab.stackId) ? tab : withoutStack(tab)));

  const ordered: TabHistory[] = [];
  const placed = new Set<string>();
  for (const tab of cleaned) {
    if (!tab.stackId) {
      ordered.push(tab);
    } else if (!placed.has(tab.stackId)) {
      placed.add(tab.stackId);
      ordered.push(...cleaned.filter((member) => member.stackId === tab.stackId));
    }
  }
  const order = [...placed];
  const nextStacks = stacks.filter((stack) => live.has(stack.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const unchanged =
    ordered.length === tabs.length &&
    ordered.every((tab, at) => tab === tabs[at]) &&
    nextStacks.length === stacks.length &&
    nextStacks.every((stack, at) => stack === stacks[at]);
  return unchanged ? { tabs, stacks } : { tabs: ordered, stacks: nextStacks };
}

export function stackMembers(tabs: TabHistory[], stackId: string): TabHistory[] {
  return tabs.filter((tab) => tab.stackId === stackId);
}

/** The id of the last tab in `stackId`, where tabs joining it go. */
function lastMemberId(tabs: TabHistory[], stackId: string): string | null {
  const members = stackMembers(tabs, stackId);
  return members[members.length - 1]?.id ?? null;
}

/** Takes `ids` out of the list and puts them, in their current order, after `afterId` (or at the end). */
function moveAfter(tabs: TabHistory[], ids: ReadonlySet<string>, afterId: string | null): TabHistory[] {
  const moving = tabs.filter((tab) => ids.has(tab.id));
  const rest = tabs.filter((tab) => !ids.has(tab.id));
  const at = afterId === null ? rest.length : rest.findIndex((tab) => tab.id === afterId) + 1;
  const insertAt = at <= 0 ? rest.length : at;
  return [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
}

/** Makes a new stack of `ids`, which gathers where the first of them is. */
export function stackTabs(state: StackedTabs, ids: readonly string[], stack: TabStack): StackedTabs {
  const chosen = new Set(ids);
  return normalizeStacks({
    tabs: state.tabs.map((tab) => (chosen.has(tab.id) ? { ...tab, stackId: stack.id } : tab)),
    stacks: [...state.stacks, stack],
  });
}

/** Moves `ids` to the end of an existing stack. */
export function addToStack(state: StackedTabs, ids: readonly string[], stackId: string): StackedTabs {
  if (!state.stacks.some((stack) => stack.id === stackId)) return state;
  const chosen = new Set(ids);
  const anchor = lastMemberId(state.tabs.filter((tab) => !chosen.has(tab.id)), stackId);
  const tagged = state.tabs.map((tab) => (chosen.has(tab.id) ? { ...tab, stackId } : tab));
  return normalizeStacks({ tabs: anchor ? moveAfter(tagged, chosen, anchor) : tagged, stacks: state.stacks });
}

/** Takes `ids` out of their stacks; each lands just after the stack it left. */
export function removeFromStack(state: StackedTabs, ids: readonly string[]): StackedTabs {
  let tabs = state.tabs;
  for (const id of ids) {
    const tab = tabs.find((candidate) => candidate.id === id);
    if (!tab?.stackId) continue;
    const stackId = tab.stackId;
    const anchor = lastMemberId(tabs.filter((candidate) => candidate.id !== id), stackId);
    tabs = tabs.map((candidate) => (candidate.id === id ? withoutStack(candidate) : candidate));
    if (anchor) tabs = moveAfter(tabs, new Set([id]), anchor);
  }
  return normalizeStacks({ tabs, stacks: state.stacks });
}

/** Turns every tab of a stack back into a plain tab, in place. */
export function ungroupStack(state: StackedTabs, stackId: string): StackedTabs {
  return normalizeStacks({
    tabs: state.tabs.map((tab) => (tab.stackId === stackId ? withoutStack(tab) : tab)),
    stacks: state.stacks.filter((stack) => stack.id !== stackId),
  });
}

export interface MoveTarget {
  /** The tab the moved ones go in front of; null for the end of the list. */
  beforeId: string | null;
  /** The stack they join, or null to leave any stack. */
  stackId: string | null;
}

/** Moves `ids` in front of a tab and into (or out of) a stack, as a drag and drop does. */
export function moveTabs(state: StackedTabs, ids: readonly string[], target: MoveTarget): StackedTabs {
  const chosen = new Set(ids);
  if (target.beforeId && chosen.has(target.beforeId)) return state;
  const moving = state.tabs
    .filter((tab) => chosen.has(tab.id))
    .map((tab) => (target.stackId ? { ...tab, stackId: target.stackId } : withoutStack(tab)));
  const rest = state.tabs.filter((tab) => !chosen.has(tab.id));
  const found = target.beforeId === null ? -1 : rest.findIndex((tab) => tab.id === target.beforeId);
  const at = found < 0 ? rest.length : found;
  return normalizeStacks({ tabs: [...rest.slice(0, at), ...moving, ...rest.slice(at)], stacks: state.stacks });
}

/** Where a fresh tab goes so it opens outside the stack `afterId` is in: after that stack's last tab. */
export function afterStackOf(tabs: TabHistory[], afterId: string): string {
  const stackId = tabs.find((tab) => tab.id === afterId)?.stackId;
  return (stackId && lastMemberId(tabs, stackId)) || afterId;
}

export type RailRun =
  | { kind: "tab"; tab: TabHistory }
  | { kind: "stack"; stack: TabStack; members: TabHistory[] };

/** The rail's rows in order: a plain tab, or a stack with its tabs. Expects a normalized list. */
export function railRuns(tabs: TabHistory[], stacks: TabStack[]): RailRun[] {
  const byId = new Map(stacks.map((stack) => [stack.id, stack]));
  const runs: RailRun[] = [];
  for (const tab of tabs) {
    const stack = tab.stackId ? byId.get(tab.stackId) : undefined;
    const last = runs[runs.length - 1];
    if (!stack) runs.push({ kind: "tab", tab });
    else if (last?.kind === "stack" && last.stack.id === stack.id) last.members.push(tab);
    else runs.push({ kind: "stack", stack, members: [tab] });
  }
  return runs;
}
