import { useCallback, type KeyboardEvent, type ReactNode } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import type { DropRow, DropZone } from '../../../lib/tabs/tabDrop';
import { rowKey } from '../../../lib/tabs/useTabDrag';
import type { TabLayout } from '../../../lib/tabs/tabLayout';

interface DraggableRowProps {
  row: DropRow;
  layout: TabLayout;
  /** Part of what is being dragged: drawn faded. */
  dragging: boolean;
  /** Where a drop on this row would land, while something is dragged over it. */
  indicator: DropZone | null;
  onMoveByKey: (row: DropRow, direction: -1 | 1) => void;
  children: ReactNode;
}

const LINE = 'pointer-events-none absolute rounded-full bg-[var(--color-primary)]';
const LINE_AT: Record<TabLayout, { before: string; after: string; into: string }> = {
  vertical: { before: 'inset-x-4 -top-1 h-0.5', after: 'inset-x-4 -bottom-1 h-0.5', into: 'inset-x-2' },
  horizontal: { before: 'inset-y-1 -start-1 w-0.5', after: 'inset-y-1 -end-1 w-0.5', into: 'inset-x-0' },
};
/** In the bar, tabs give up width before the row scrolls; a stack's chip keeps its own. */
const BAR_WIDTH: Record<DropRow['kind'], string> = { tab: 'w-[220px] min-w-[120px]', stack: 'shrink-0' };

/** A tab or stack that can be dragged, dropped on, and moved with Alt+Up and Alt+Down. */
export function DraggableRow({ row, layout, dragging, indicator, onMoveByKey, children }: DraggableRowProps) {
  const id = rowKey(row);
  const { setNodeRef: setDragRef, listeners } = useDraggable({ id });
  const { setNodeRef: setDropRef } = useDroppable({ id });
  const setRef = useCallback(
    (node: HTMLElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    onMoveByKey(row, event.key === 'ArrowUp' ? -1 : 1);
  };

  return (
    <div
      ref={setRef}
      data-tab-row={id}
      {...listeners}
      onKeyDown={onKeyDown}
      className={`relative transition-opacity duration-150 ease-out ${layout === 'horizontal' ? BAR_WIDTH[row.kind] : ''} ${dragging ? 'opacity-40' : ''}`}
    >
      {children}
      {indicator === 'before' && <span aria-hidden className={`${LINE} ${LINE_AT[layout].before}`} />}
      {indicator === 'after' && <span aria-hidden className={`${LINE} ${LINE_AT[layout].after}`} />}
      {indicator === 'into' && (
        <span aria-hidden className={`pointer-events-none absolute inset-y-0 rounded-full ring-2 ring-[var(--color-primary)] ${LINE_AT[layout].into}`} />
      )}
    </div>
  );
}
