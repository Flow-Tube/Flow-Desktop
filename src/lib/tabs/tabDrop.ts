import type { TabHistory } from "./tabHistory";
import { railRuns, type MoveTarget, type TabStack } from "./tabStacks";

/** Where on a row the pointer is: above it, on it (to stack with it), or below it. */
export type DropZone = "before" | "into" | "after";

/** The row a drag is over. */
export type DropRow = { kind: "tab"; id: string } | { kind: "stack"; stackId: string };

/** What is being dragged: some tabs (one, or the picked ones), or a whole stack. */
export type DragSource = { kind: "tabs"; ids: string[] } | { kind: "stack"; stackId: string };

export type DropPlan =
  | { kind: "move"; ids: string[]; target: MoveTarget }
  /** Start a new stack of the target and the dragged tabs; `place` first puts them just after the target. */
  | { kind: "stack-with"; ids: string[]; targetId: string; place: MoveTarget };

/** The middle half of a row means "stack with it", where that is possible; the rest means beside it. */
export function dropZone(pointerY: number, top: number, height: number, canStackInto: boolean): DropZone {
  const at = height > 0 ? (pointerY - top) / height : 0.5;
  if (!canStackInto) return at < 0.5 ? "before" : "after";
  if (at < 0.25) return "before";
  if (at > 0.75) return "after";
  return "into";
}

/** Whether a drop on the middle of `row` can stack: tabs onto a tab or a stack, never a stack into anything. */
export function canStackInto(source: DragSource, row: DropRow): boolean {
  if (source.kind === "stack") return false;
  return row.kind === "stack" || !source.ids.includes(row.id);
}

function members(tabs: TabHistory[], stackId: string): TabHistory[] {
  return tabs.filter((tab) => tab.stackId === stackId);
}

/**
 * Turns a drop into a change of the tab list. A stack always moves whole and
 * lands beside other stacks, never inside one. Tabs dropped beside a stacked
 * tab join its stack; dropped beside a stack's row they stay outside it,
 * except just under an open stack's row, which is the top of that stack.
 */
export function planDrop(
  tabs: TabHistory[],
  stacks: TabStack[],
  source: DragSource,
  row: DropRow,
  zone: DropZone,
): DropPlan | null {
  const ids = source.kind === "tabs" ? source.ids : members(tabs, source.stackId).map((tab) => tab.id);
  if (ids.length === 0) return null;
  const moving = new Set(ids);
  const keepStack = source.kind === "stack" ? source.stackId : null;
  // Positions are taken among the tabs that stay put: a moving tab can't be the one others land before.
  const still = tabs.filter((tab) => !moving.has(tab.id));
  const after = (id: string) => still[still.findIndex((tab) => tab.id === id) + 1]?.id ?? null;

  if (row.kind === "tab") {
    if (moving.has(row.id)) return null;
    const target = tabs.find((tab) => tab.id === row.id);
    if (!target) return null;
    const targetStack = target.stackId ?? null;
    if (zone === "into") {
      if (source.kind === "stack") return null;
      return targetStack
        ? { kind: "move", ids, target: { beforeId: after(target.id), stackId: targetStack } }
        : { kind: "stack-with", ids, targetId: target.id, place: { beforeId: after(target.id), stackId: null } };
    }
    if (keepStack) {
      // A stack dropped beside a tab inside another stack goes beside that whole stack.
      const around = targetStack && targetStack !== keepStack ? members(still, targetStack) : [target];
      const edge = zone === "before" ? around[0] : around[around.length - 1];
      if (!edge) return null;
      const beforeId = zone === "before" ? edge.id : after(edge.id);
      return { kind: "move", ids, target: { beforeId, stackId: keepStack } };
    }
    const beforeId = zone === "before" ? target.id : after(target.id);
    return { kind: "move", ids, target: { beforeId, stackId: targetStack } };
  }

  const stack = stacks.find((candidate) => candidate.id === row.stackId);
  const inStack = members(still, row.stackId);
  const first = inStack[0];
  const last = inStack[inStack.length - 1];
  if (!stack || !first || !last || keepStack === row.stackId) return null;
  if (zone === "into") {
    if (source.kind === "stack") return null;
    return { kind: "move", ids, target: { beforeId: after(last.id), stackId: row.stackId } };
  }
  if (zone === "before") return { kind: "move", ids, target: { beforeId: first.id, stackId: keepStack } };
  if (!stack.collapsed && !keepStack) return { kind: "move", ids, target: { beforeId: first.id, stackId: row.stackId } };
  return { kind: "move", ids, target: { beforeId: after(last.id), stackId: keepStack } };
}

/** The rows a person sees, top to bottom: plain tabs, stack rows, and the tabs of open stacks. */
export function visibleRows(tabs: TabHistory[], stacks: TabStack[]): DropRow[] {
  const rows: DropRow[] = [];
  for (const run of railRuns(tabs, stacks)) {
    if (run.kind === "tab") {
      rows.push({ kind: "tab", id: run.tab.id });
      continue;
    }
    rows.push({ kind: "stack", stackId: run.stack.id });
    if (!run.stack.collapsed) for (const tab of run.members) rows.push({ kind: "tab", id: tab.id });
  }
  return rows;
}

/**
 * The drop that moves `source` one visible row up (-1) or down (1), for Alt+Arrow keys.
 * Tabs step into a stack at its near end and out of it past its edge, one row at a time;
 * a stack steps past one row or one whole stack.
 */
export function keyboardDrop(
  tabs: TabHistory[],
  stacks: TabStack[],
  source: DragSource,
  direction: -1 | 1,
): { row: DropRow; zone: DropZone } | null {
  const rows = visibleRows(tabs, stacks);
  const stackOf = (row: DropRow) => (row.kind === "stack" ? row.stackId : tabs.find((tab) => tab.id === row.id)?.stackId ?? null);
  const moving = new Set(source.kind === "tabs" ? source.ids : []);
  const isSource = (row: DropRow) =>
    source.kind === "tabs" ? row.kind === "tab" && moving.has(row.id) : stackOf(row) === source.stackId;
  const own = rows.flatMap((row, index) => (isSource(row) ? [index] : []));
  if (own.length === 0) return null;
  const row = rows[direction < 0 ? Math.min(...own) - 1 : Math.max(...own) + 1];
  if (!row) return null;
  if (source.kind === "stack") return { row, zone: direction < 0 ? "before" : "after" };
  const first = tabs.find((tab) => moving.has(tab.id));
  const home = first?.stackId ?? null;
  const elsewhere = stackOf(row) !== home;
  if (direction > 0) return { row, zone: home && elsewhere ? "before" : "after" };
  return { row, zone: row.kind === "tab" && stackOf(row) && elsewhere ? "after" : "before" };
}
