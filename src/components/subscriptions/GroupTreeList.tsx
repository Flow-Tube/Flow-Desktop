import { useMemo, useState } from "react";
import { closestCenter, DndContext, type DragMoveEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";

import { inlineSign } from "../../lib/direction";
import { useListDragSensors } from "../../lib/sortableList";
import { dragPlace, groupTree, openRows, stepPlace, type GroupPlace } from "../../lib/subscriptionGroupTree";
import type { SubscriptionGroup } from "../../store/useSubscriptionStore";
import { GROUP_INDENT_PX } from "./groupIndent";
import { GroupTreeRowItem } from "./GroupTreeRowItem";

interface GroupTreeListProps {
  groups: SubscriptionGroup[];
  onEdit: (group: SubscriptionGroup) => void;
  onNewSubgroup: (parent: string) => void;
  onDelete: (name: string) => void;
  onPlace: (name: string, place: GroupPlace) => void;
}

/** The viewer's groups as a tree. A dragged group takes its subgroups along, and nests when pulled sideways. */
export function GroupTreeList({ groups, onEdit, onNewSubgroup, onDelete, onPlace }: GroupTreeListProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [drag, setDrag] = useState<{ name: string; depth: number } | null>(null);
  const sensors = useListDragSensors();

  const tree = useMemo(() => groupTree(groups), [groups]);
  const draggedName = drag?.name;
  const rows = useMemo(
    () => openRows(tree, draggedName === undefined ? closed : new Set([...closed, draggedName])),
    [tree, closed, draggedName],
  );
  const nested = tree.some((row) => row.hasSubgroups);
  const names = useMemo(() => rows.map((row) => row.group.name), [rows]);

  const setOpen = (name: string, open: boolean) =>
    setClosed((current) => {
      const next = new Set(current);
      if (open) next.delete(name);
      else next.add(name);
      return next;
    });

  const placeFor = ({ active, over, delta }: DragMoveEvent) => {
    const from = names.indexOf(String(active.id));
    const to = over ? names.indexOf(String(over.id)) : -1;
    return to < 0 ? null : dragPlace(rows, from, to, Math.round((delta.x * inlineSign()) / GROUP_INDENT_PX));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={({ active }) => {
        const row = rows.find((other) => other.group.name === active.id);
        if (row) setDrag({ name: row.group.name, depth: row.depth });
      }}
      onDragMove={(event) => {
        const place = placeFor(event);
        if (place) setDrag((current) => (current && current.depth !== place.depth ? { ...current, depth: place.depth } : current));
      }}
      onDragCancel={() => setDrag(null)}
      onDragEnd={(event) => {
        const place = placeFor(event);
        setDrag(null);
        if (!place) return;
        if (place.parent !== null) setOpen(place.parent, true);
        onPlace(String(event.active.id), { parent: place.parent, after: place.after });
      }}
    >
      <SortableContext items={names} strategy={verticalListSortingStrategy}>
        <div className="divide-y divide-outline-soft">
          {rows.map((row) => {
            const { name } = row.group;
            const up = stepPlace(tree, name, -1);
            const down = stepPlace(tree, name, 1);
            return (
              <GroupTreeRowItem
                key={name}
                row={row}
                depth={drag?.name === name ? drag.depth : row.depth}
                nested={nested}
                open={!closed.has(name) && drag?.name !== name}
                onToggle={() => setOpen(name, closed.has(name))}
                onEdit={() => onEdit(row.group)}
                onNewSubgroup={() => {
                  setOpen(name, true);
                  onNewSubgroup(name);
                }}
                onDelete={() => onDelete(name)}
                onMoveUp={up ? () => onPlace(name, up) : undefined}
                onMoveDown={down ? () => onPlace(name, down) : undefined}
              />
            );
          })}
        </div>
      </SortableContext>
    </DndContext>
  );
}
