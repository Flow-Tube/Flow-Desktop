import { useCallback, useRef, useState } from "react";
import {
  PointerSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useTabsStore } from "../../store/useTabsStore";
import { canStackInto, dropZone, keyboardDrop, planDrop, type DragSource, type DropPlan, type DropRow, type DropZone } from "./tabDrop";
import type { TabSelectionControls } from "./useTabSelection";
import type { TabLayout } from "./tabLayout";
import { isRtl } from "../direction";

/** The id a rail row registers with dnd-kit, as a drag source and as a drop target. */
export function rowKey(row: DropRow): string {
  return row.kind === "tab" ? `tab:${row.id}` : `stack:${row.stackId}`;
}

function parseRowKey(key: string): DropRow | null {
  if (key.startsWith("tab:")) return { kind: "tab", id: key.slice(4) };
  if (key.startsWith("stack:")) return { kind: "stack", stackId: key.slice(6) };
  return null;
}

type Rect = { top: number; left: number; right: number; width: number; height: number };

/** A row's extent in reading order: top to bottom in the rail, inline start to end in the bar. */
export function rowSpan(rect: Rect, layout: TabLayout): { start: number; size: number } {
  if (layout === "vertical") return { start: rect.top, size: rect.height };
  return { start: isRtl() ? -rect.right : rect.left, size: rect.width };
}

function rowMiddle(rect: Rect, layout: TabLayout): number {
  const { start, size } = rowSpan(rect, layout);
  return start + size / 2;
}

/** The row under the dragged row's middle, or the nearest one when it is between rows. */
const rowAtMiddle = (layout: TabLayout): CollisionDetection => ({ collisionRect, droppableRects, droppableContainers }) => {
  const middle = rowMiddle(collisionRect, layout);
  let best: (typeof droppableContainers)[number] | null = null;
  let bestDistance = Infinity;
  for (const container of droppableContainers) {
    const rect = droppableRects.get(container.id);
    if (!rect) continue;
    const { start, size } = rowSpan(rect, layout);
    const distance = Math.max(start - middle, middle - start - size, 0);
    if (distance < bestDistance) {
      best = container;
      bestDistance = distance;
    }
  }
  return best ? [{ id: best.id, data: { droppableContainer: best, value: bestDistance } }] : [];
};

const COLLISION: Record<TabLayout, CollisionDetection> = {
  vertical: rowAtMiddle("vertical"),
  horizontal: rowAtMiddle("horizontal"),
};

export interface TabDrag {
  source: DragSource;
  over: DropRow | null;
  zone: DropZone | null;
}

/** A picked tab drags every picked tab with it; any other tab drags alone. */
function sourceFor(row: DropRow, selection: ReadonlySet<string>): DragSource {
  if (row.kind === "stack") return { kind: "stack", stackId: row.stackId };
  if (!selection.has(row.id) || selection.size < 2) return { kind: "tabs", ids: [row.id] };
  return { kind: "tabs", ids: useTabsStore.getState().tabs.filter((tab) => selection.has(tab.id)).map((tab) => tab.id) };
}

/** Applies a drop; a new stack's id goes to `onStackCreated` so it can be named right away. */
function applyDrop(plan: DropPlan, onStackCreated: (stackId: string) => void) {
  const store = useTabsStore.getState();
  if (plan.kind === "move") {
    store.moveTabs(plan.ids, plan.target);
    return;
  }
  store.moveTabs(plan.ids, plan.place);
  const stackId = store.createStack([plan.targetId, ...plan.ids]);
  if (stackId) onStackCreated(stackId);
}

/** Keeps focus on a row the keyboard moved: moving into or out of a stack draws it anew. */
function refocus(row: DropRow) {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-tab-row="${CSS.escape(rowKey(row))}"] button`)?.focus();
  });
}

/** Drag and drop for the open tabs: reorder, stack onto a tab, add to a stack, move a stack. */
export function useTabDrag(layout: TabLayout, selection: TabSelectionControls, onStackCreated: (stackId: string) => void) {
  const [drag, setDragState] = useState<TabDrag | null>(null);
  // The live drag, read by the end handler; state alone would make the drop run inside an updater.
  const dragRef = useRef<TabDrag | null>(null);
  const setDrag = useCallback((next: TabDrag | null) => {
    dragRef.current = next;
    setDragState(next);
  }, []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onDragStart = useCallback(
    (event: DragStartEvent) => {
      const row = parseRowKey(String(event.active.id));
      if (row) setDrag({ source: sourceFor(row, selection.selection.ids), over: null, zone: null });
    },
    [selection.selection.ids, setDrag],
  );

  const onDragMove = useCallback(
    (event: DragMoveEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const dragged = event.active.rect.current.translated;
      const over = event.over ? parseRowKey(String(event.over.id)) : null;
      if (!over || !dragged || !event.over) {
        if (current.over) setDrag({ ...current, over: null, zone: null });
        return;
      }
      const { start, size } = rowSpan(event.over.rect, layout);
      const zone = dropZone(rowMiddle(dragged, layout), start, size, canStackInto(current.source, over));
      if (current.over && rowKey(current.over) === rowKey(over) && current.zone === zone) return;
      setDrag({ ...current, over, zone });
    },
    [layout, setDrag],
  );

  const onDragEnd = useCallback(
    () => {
      const current = dragRef.current;
      setDrag(null);
      if (!current?.over || !current.zone) return;
      const { tabs, stacks } = useTabsStore.getState();
      const plan = planDrop(tabs, stacks, current.source, current.over, current.zone);
      if (!plan) return;
      applyDrop(plan, onStackCreated);
      selection.clear();
    },
    [onStackCreated, selection, setDrag],
  );

  const onDragCancel = useCallback(() => setDrag(null), [setDrag]);

  /** Alt+Up or Alt+Down on a focused row: one row up or down. */
  const moveByKey = useCallback(
    (row: DropRow, direction: -1 | 1) => {
      const { tabs, stacks } = useTabsStore.getState();
      const source = sourceFor(row, selection.selection.ids);
      const step = keyboardDrop(tabs, stacks, source, direction);
      const plan = step && planDrop(tabs, stacks, source, step.row, step.zone);
      if (!plan) return;
      applyDrop(plan, onStackCreated);
      refocus(row);
    },
    [onStackCreated, selection.selection.ids],
  );

  return {
    drag,
    moveByKey,
    context: { sensors, collisionDetection: COLLISION[layout], onDragStart, onDragMove, onDragEnd, onDragCancel },
  };
}
