import { useCallback, type KeyboardEvent, type ReactNode } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import type { DropRow, DropZone } from '../../../lib/tabs/tabDrop';
import { rowKey } from '../../../lib/tabs/useTabDrag';

interface DraggableRowProps {
  row: DropRow;
  /** Part of what is being dragged: drawn faded. */
  dragging: boolean;
  /** Where a drop on this row would land, while something is dragged over it. */
  indicator: DropZone | null;
  onMoveByKey: (row: DropRow, direction: -1 | 1) => void;
  children: ReactNode;
}

const LINE = 'pointer-events-none absolute inset-x-4 h-0.5 rounded-full bg-[var(--color-primary)]';

/** A rail row that can be dragged, dropped on, and moved with Alt+Up and Alt+Down. */
export function DraggableRow({ row, dragging, indicator, onMoveByKey, children }: DraggableRowProps) {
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
      className={`relative transition-opacity duration-150 ease-out ${dragging ? 'opacity-40' : ''}`}
    >
      {children}
      {indicator === 'before' && <span aria-hidden className={`${LINE} -top-1`} />}
      {indicator === 'after' && <span aria-hidden className={`${LINE} -bottom-1`} />}
      {indicator === 'into' && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 inset-x-2 rounded-full ring-2 ring-[var(--color-primary)]" />
      )}
    </div>
  );
}
