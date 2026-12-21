import { useState, type ReactNode } from "react";
import { closestCenter, DndContext } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronDown, ChevronUp, GripVertical, MoreVertical, Pencil, Tag, Trash2 } from "lucide-react";

import { channelCountLabel } from "../../lib/channelGroupLabels";
import { alignToEnd } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { resolveDragMove, sortableRowStyle, useListDragSensors } from "../../lib/sortableList";
import type { ChannelTag } from "../../lib/subscriptionTags";
import type { MenuAnchor } from "../ui/AnchoredPortalMenu";
import { MediaMenu, type MediaMenuAction } from "../ui/MediaMenu";

const ICON_BUTTON =
  "grid h-8 w-8 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

const action = (id: string, label: string, icon: ReactNode, onSelect: () => void): MediaMenuAction => ({ id, label, icon, onSelect });

interface TagRowProps {
  name: string;
  count: number;
  onEdit: () => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

function TagRow({ name, count, onEdit, onDelete, onMoveUp, onMoveDown }: TagRowProps) {
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: name });

  const actions: MediaMenuAction[] = [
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
      <Tag size={15} className="shrink-0 text-chrome-neutral-400" />
      <button type="button" className="min-w-0 flex-1 rounded-md px-1 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" onClick={onEdit}>
        <div dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{name}</div>
        <div className="text-xs text-chrome-neutral-400">{channelCountLabel(count)}</div>
      </button>
      <button type="button" aria-label={getString("subscriptions_tags_edit")} className={ICON_BUTTON} onClick={onEdit}>
        <Pencil size={15} />
      </button>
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

interface TagListProps {
  tags: ChannelTag[];
  /** How many followed channels each tag has. */
  countOf: (tag: ChannelTag) => number;
  onEdit: (tag: ChannelTag) => void;
  onDelete: (name: string) => void;
  onMove: (from: number, to: number) => void;
}

/** The viewer's tags in their chip order, dragged by their handles or moved from their menus. */
export function TagList({ tags, countOf, onEdit, onDelete, onMove }: TagListProps) {
  const sensors = useListDragSensors();
  const names = tags.map((tag) => tag.name);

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
          {tags.map((tag, index) => (
            <TagRow
              key={tag.name}
              name={tag.name}
              count={countOf(tag)}
              onEdit={() => onEdit(tag)}
              onDelete={() => onDelete(tag.name)}
              onMoveUp={index > 0 ? () => onMove(index, index - 1) : undefined}
              onMoveDown={index < tags.length - 1 ? () => onMove(index, index + 1) : undefined}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
