import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, FolderPlus, GripVertical, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";

import { channelCountLabel } from "../../lib/channelGroupLabels";
import { alignToEnd } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { sortableRowStyle } from "../../lib/sortableList";
import type { GroupTreeRow } from "../../lib/subscriptionGroupTree";
import type { MenuAnchor } from "../ui/AnchoredPortalMenu";
import { MediaMenu, type MediaMenuAction } from "../ui/MediaMenu";
import { groupIndent } from "./groupIndent";
import { GroupToggle } from "./GroupToggle";

interface GroupTreeRowItemProps {
  row: GroupTreeRow;
  /** Its level, or while it is dragged the one it would drop into. */
  depth: number;
  /** Some group in the list has subgroups, so names leave room for the arrow. */
  nested: boolean;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onNewSubgroup: () => void;
  onDelete: () => void;
  /** Absent at that end of its level. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

const ICON_BUTTON =
  "grid h-8 w-8 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

const action = (id: string, label: string, icon: ReactNode, onSelect: () => void): MediaMenuAction => ({ id, label, icon, onSelect });

/** A group in Manage Groups: dragged by its handle, or moved from its menu. */
export function GroupTreeRowItem({
  row,
  depth,
  nested,
  open,
  onToggle,
  onEdit,
  onNewSubgroup,
  onDelete,
  onMoveUp,
  onMoveDown,
}: GroupTreeRowItemProps) {
  const { name, channelIds } = row.group;
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: name });

  const actions: MediaMenuAction[] = [
    action("subgroup", getString("subscriptions_groups_new_subgroup"), <FolderPlus size={16} />, onNewSubgroup),
    ...(onMoveUp ? [action("up", getString("notes_move_up"), <ChevronUp size={16} />, onMoveUp)] : []),
    ...(onMoveDown ? [action("down", getString("notes_move_down"), <ChevronDown size={16} />, onMoveDown)] : []),
    { ...action("delete", getString("delete"), <Trash2 size={16} />, onDelete), group: "feed", danger: true },
  ];

  return (
    <div
      ref={setNodeRef}
      // Its indent already shows how far it was pulled sideways.
      style={sortableRowStyle(transform && { ...transform, x: 0 }, transition)}
      className={`flex items-center gap-1 py-2 pe-2 ${groupIndent(depth)} ${isDragging ? "relative z-10 bg-surface-container-high" : ""}`}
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
      {row.hasSubgroups ? <GroupToggle name={name} open={open} onToggle={onToggle} /> : nested ? <span className="w-7 shrink-0" /> : null}
      <button type="button" className="min-w-0 flex-1 rounded-md px-1 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" onClick={onEdit}>
        <div dir="auto" className="line-clamp-1 text-sm font-medium text-chrome-neutral-100">{name}</div>
        <div className="text-xs text-chrome-neutral-400">{channelCountLabel(channelIds.length)}</div>
      </button>
      <button type="button" aria-label={getString("subscriptions_groups_edit")} className={ICON_BUTTON} onClick={onEdit}>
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
