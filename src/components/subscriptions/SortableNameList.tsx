import { useState, type ReactNode } from "react";
import { closestCenter, DndContext } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronDown, ChevronUp, GripVertical, MoreVertical, Pencil, Trash2 } from "lucide-react";

import { alignToEnd } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { resolveDragMove, sortableRowStyle, useListDragSensors } from "../../lib/sortableList";
import type { MenuAnchor } from "../ui/AnchoredPortalMenu";
import { MediaMenu, type MediaMenuAction } from "../ui/MediaMenu";

const ICON_BUTTON =
  "grid h-8 w-8 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

const action = (id: string, label: string, icon: ReactNode, onSelect: () => void): MediaMenuAction => ({ id, label, icon, onSelect });

/** A row of a sortable list: its name, a line under it, and menu actions of its own. */
export interface NamedItem {
  name: string;
  detail: string;
  actions?: MediaMenuAction[];
}

interface ItemRowProps {
  item: NamedItem;
  icon: ReactNode;
  /** Absent when the item is not edited here. */
  edit?: { label: string; onEdit: () => void };
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

function ItemRow({ item, icon, edit, onDelete, onMoveUp, onMoveDown }: ItemRowProps) {
  const { name, detail } = item;
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: name });

  const actions: MediaMenuAction[] = [
    ...(item.actions ?? []),
    ...(onMoveUp ? [action("up", getString("notes_move_up"), <ChevronUp size={16} />, onMoveUp)] : []),
    ...(onMoveDown ? [action("down", getString("notes_move_down"), <ChevronDown size={16} />, onMoveDown)] : []),
    { ...action("delete", getString("delete"), <Trash2 size={16} />, onDelete), group: "feed", danger: true },
  ];

  return (
    <div
      ref={setNodeRef}
      style={sortableRowStyle(transform && { ...transform, x: 0 }, transition)}
      className={`flex items-center gap-1 py-2 pe-2 ps-1 ${isDragging ? "relative z-10 bg-surface-container-high" : ""}`}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={getString("reorder_item", name)}
        className={`${ICON_BUTTON} cursor-grab touch-none active:cursor-grabbing`}
      >
        <GripVertical size={15} />
      </button>
      <span className="shrink-0 text-chrome-neutral-400">{icon}</span>
      {edit ? (
        <button type="button" className="min-w-0 flex-1 rounded-md px-1 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" onClick={edit.onEdit}>
          <div dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{name}</div>
          <div dir="auto" className="line-clamp-1 text-xs text-chrome-neutral-400">{detail}</div>
        </button>
      ) : (
        <div className="min-w-0 flex-1 px-1">
          <div dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{name}</div>
          <div dir="auto" className="line-clamp-1 text-xs text-chrome-neutral-400">{detail}</div>
        </div>
      )}
      {edit ? (
        <button type="button" aria-label={edit.label} className={ICON_BUTTON} onClick={edit.onEdit}>
          <Pencil size={15} />
        </button>
      ) : null}
      <button
        type="button"
        aria-label={getString("more_options")}
        aria-haspopup="menu"
        aria-expanded={menuAnchor !== null}
        className={ICON_BUTTON}
        onMouseDown={(event) => {
          // The open menu closes on any outside press, and the click below would reopen it.
          if (menuAnchor) event.stopPropagation();
        }}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenuAnchor(menuAnchor ? null : { top: rect.bottom + 4, flipBottom: rect.top - 4, ...alignToEnd(rect) });
        }}
      >
        <MoreVertical size={15} />
      </button>
      {menuAnchor ? (
        <MediaMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} actions={actions} header={{ title: name }} className="z-[70]" />
      ) : null}
    </div>
  );
}

interface SortableNameListProps {
  items: NamedItem[];
  icon: ReactNode;
  /** Absent when the items are not edited here. */
  edit?: { label: string; onEdit: (name: string) => void };
  onDelete: (name: string) => void;
  onMove: (from: number, to: number) => void;
}

/** Named items in their chip order, such as tags or saved feeds, dragged by their handles or moved from their menus. */
export function SortableNameList({ items, icon, edit, onDelete, onMove }: SortableNameListProps) {
  const sensors = useListDragSensors();
  const names = items.map((item) => item.name);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={(event) => {
        const move = resolveDragMove(event, names);
        if (move) onMove(...move);
      }}
    >
      <SortableContext items={names} strategy={verticalListSortingStrategy}>
        <div className="divide-y divide-outline-soft">
          {items.map((item, index) => (
            <ItemRow
              key={item.name}
              item={item}
              icon={icon}
              edit={edit && { label: edit.label, onEdit: () => edit.onEdit(item.name) }}
              onDelete={() => onDelete(item.name)}
              onMoveUp={index > 0 ? () => onMove(index, index - 1) : undefined}
              onMoveDown={index < items.length - 1 ? () => onMove(index, index + 1) : undefined}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
