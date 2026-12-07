import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { GripVertical, ListChecks, ListMinus, ListPlus, ListX, Pencil, Trash2 } from "lucide-react";

import { CategoryChips } from "../components/layout/CategoryChips";
import { DynamicListPage } from "../components/titles/lists/DynamicListPage";
import { PickForMeButton } from "../components/titles/pick/PickForMeButton";
import { TITLE_GRID, TitleGrid } from "../components/titles/TitleGrid";
import { TitlePosterCard, posterId, type PosterItem } from "../components/titles/TitlePosterCard";
import { TitlesLoading } from "../components/titles/TitleStates";
import { Button } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { EmptyState } from "../components/ui/EmptyState";
import { IconButton } from "../components/ui/IconButton";
import { InfoDialog } from "../components/ui/InfoDialog";
import type { MediaMenuAction } from "../components/ui/MediaMenu";
import { Select } from "../components/ui/Select";
import { SelectionBar } from "../components/ui/SelectionBar";
import { TextInput } from "../components/ui/TextInput";
import type { ListItem } from "../lib/api/titleLists";
import { getPlural, getString } from "../lib/i18n/index";
import { resolveDragMove, sortableRowStyle, useListDragSensors } from "../lib/sortableList";
import { canReorder, moveItem, sortedList, type ListOrder } from "../lib/titles/titleLists";
import { useListItems } from "../lib/titles/useListItems";
import type { WatchlistKind } from "../lib/titles/watchlist";
import { useTitleListsStore } from "../store/useTitleListsStore";
import { useTitlesStore } from "../store/useTitlesStore";
import { changePosterAction } from "../lib/titles/posters";

const ORDERS: ListOrder[] = ["manual", "added", "title", "year"];
const ORDER_LABELS = {
  manual: "titles_list_sort_manual",
  added: "titles_library_sort_added",
  title: "titles_library_sort_title",
  year: "titles_library_sort_year",
} as const;
const MAX_NAME_CHARS = 100;

function SortableCard({ item, saved, actions }: { item: ListItem; saved: boolean; actions: MediaMenuAction[] }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <div ref={setNodeRef} style={sortableRowStyle(transform, transition)} className={`group/drag relative min-w-0 ${isDragging ? "z-10 opacity-80" : ""}`}>
      <TitlePosterCard item={item} saved={saved} extraActions={actions} />
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={getString("titles_list_drag", item.title)}
        title={getString("titles_list_drag", item.title)}
        className="absolute start-3.5 top-3.5 grid h-8 w-8 cursor-grab touch-none place-items-center rounded-full bg-chrome-black/70 text-chrome-white opacity-0 transition-opacity duration-200 ease-out hover:bg-chrome-black/85 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing group-hover/drag:opacity-100"
      >
        <GripVertical size={18} />
      </button>
    </div>
  );
}

function RenameDialog({ name, onSave, onClose }: { name: string; onSave: (name: string) => void; onClose: () => void }) {
  const [text, setText] = useState(name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    onSave(text.trim());
    onClose();
  };
  return (
    <InfoDialog title={getString("titles_list_rename")} closeLabel={getString("close")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextInput autoFocus value={text} maxLength={MAX_NAME_CHARS} onChange={setText} aria-label={getString("titles_list_name")} className="py-2" />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="tonal" onClick={onClose}>
            {getString("cancel")}
          </Button>
          <Button type="submit" disabled={!text.trim()}>
            {getString("save")}
          </Button>
        </div>
      </form>
    </InfoDialog>
  );
}

/** One of the viewer's own lists, or a dynamic list worked out from its rules. */
export default function TitlesList() {
  const listId = Number(useParams().id);
  const list = useTitleListsStore((s) => s.lists.find((l) => l.id === listId) ?? null);
  if (list?.rules) return <DynamicListPage list={{ ...list, rules: list.rules }} />;
  return <OwnList />;
}

/** One of the viewer's own lists: its titles in their order, which a drag changes (3.1). */
function OwnList() {
  const listId = Number(useParams().id);
  const navigate = useNavigate();
  const { lists, loaded, rename, remove, removeItems, openAdd } = useTitleListsStore();
  const load = useTitleListsStore((s) => s.load);
  const list = lists.find((l) => l.id === listId) ?? null;
  const { items, error, reload, reorder, drop } = useListItems(listId);
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const [order, setOrder] = useState<ListOrder>("manual");
  const [kind, setKind] = useState<WatchlistKind>("all");
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const sensors = useListDragSensors();

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  const shown = useMemo(() => (items ? sortedList(items, kind, order) : []), [items, kind, order]);
  const dragging = canReorder(kind, order) && !selected && shown.length > 1;
  const picked = selected ? shown.filter((item) => selected.has(posterId(item))) : [];
  const kinds: Array<{ id: WatchlistKind; label: string }> = [
    { id: "all", label: getString("history_filter_all") },
    { id: "movie", label: getString("titles_section_movies") },
    { id: "tv", label: getString("titles_section_shows") },
  ];

  const takeOut = async (ids: string[]) => {
    if (await removeItems(listId, ids)) drop(new Set(ids));
  };
  const actionsOf = (item: PosterItem): MediaMenuAction[] => [
    changePosterAction(item),
    {
      id: "remove-from-list",
      label: getString("titles_list_remove_from"),
      icon: <ListMinus size={18} />,
      group: "feed",
      danger: true,
      onSelect: () => void takeOut([(item as ListItem).id]),
    },
  ];
  const onDragEnd = (event: DragEndEvent) => {
    if (!items) return;
    const move = resolveDragMove(
      event,
      items.map((item) => item.id),
    );
    if (move) void reorder(moveItem(items, move[0], move[1]));
  };
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (loaded && !list) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
        <EmptyState icon={ListX} title={getString("titles_list_gone")}>
          <Button variant="tonal" onClick={() => navigate("/library/titles?tab=lists")}>
            {getString("titles_lists")}
          </Button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 dir="auto" className="truncate text-3xl font-bold tracking-tight text-chrome-neutral-100">
              {list?.name ?? " "}
            </h1>
            {items ? <p className="text-sm tabular-nums text-chrome-neutral-400">{getPlural("titles_list_count", items.length)}</p> : null}
          </div>
          <div className="flex items-center gap-1">
            {list && items && items.length > 0 ? <PickForMeButton source={list.id} /> : null}
            <IconButton aria-label={getString("titles_list_rename")} title={getString("titles_list_rename")} disabled={!list} onClick={() => setRenaming(true)}>
              <Pencil size={18} />
            </IconButton>
            <IconButton aria-label={getString("titles_list_delete")} title={getString("titles_list_delete")} disabled={!list} onClick={() => setDeleting(true)}>
              <Trash2 size={18} />
            </IconButton>
          </div>
        </div>
        {selected ? (
          <SelectionBar
            summary={getPlural("playlist_selected_count", picked.length)}
            hasSelection={picked.length > 0}
            allSelected={picked.length === shown.length && shown.length > 0}
            onToggleAll={() => setSelected(picked.length === shown.length ? new Set() : new Set(shown.map(posterId)))}
            onDone={() => setSelected(null)}
            actions={[
              {
                key: "add",
                icon: <ListPlus size={16} />,
                label: getString("titles_add_to_custom_list"),
                onClick: () => {
                  openAdd(picked);
                  setSelected(null);
                },
              },
              {
                key: "remove",
                icon: <ListMinus size={16} />,
                label: getString("titles_list_remove_from"),
                destructive: true,
                onClick: () => {
                  void takeOut(picked.map((item) => item.id));
                  setSelected(null);
                },
              },
            ]}
          />
        ) : (
          <div className="flex flex-col gap-4 md:flex-row md:items-center">
            <Select
              value={order}
              onChange={(value) => setOrder(value as ListOrder)}
              options={ORDERS.map((value) => ({ value, label: getString(ORDER_LABELS[value]) }))}
              className="w-full md:w-52"
            />
            <CategoryChips
              categories={kinds.map((k) => k.label)}
              activeCategory={kinds.find((k) => k.id === kind)?.label}
              onCategoryChange={(label) => setKind(kinds.find((k) => k.label === label)?.id ?? "all")}
              sticky={false}
              className="py-0"
            />
            <IconButton
              aria-label={getString("playlist_select")}
              title={getString("playlist_select")}
              disabled={shown.length === 0}
              onClick={() => setSelected(new Set())}
              className="md:ms-auto"
            >
              <ListChecks size={18} />
            </IconButton>
          </div>
        )}
        {error && !items ? (
          <EmptyState icon={ListX} title={getString("titles_list_failed")}>
            <Button variant="tonal" onClick={reload}>
              {getString("retry")}
            </Button>
          </EmptyState>
        ) : !items ? (
          <TitlesLoading rows={2} />
        ) : shown.length === 0 ? (
          <EmptyState icon={ListPlus} title={getString("titles_list_empty_title")} body={getString("titles_list_empty_body")} />
        ) : dragging ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={shown.map((item) => item.id)} strategy={rectSortingStrategy}>
              <div className={TITLE_GRID}>
                {shown.map((item) => (
                  <SortableCard key={item.id} item={item} saved={savedIds.has(posterId(item))} actions={actionsOf(item)} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        ) : (
          <TitleGrid
            items={shown}
            savedIds={savedIds}
            idOf={posterId}
            selection={selected ? { selected, onToggle: toggle } : null}
            actionsOf={actionsOf}
          />
        )}
      </div>
      {renaming && list ? <RenameDialog name={list.name} onSave={(name) => void rename(list.id, name)} onClose={() => setRenaming(false)} /> : null}
      {deleting && list ? (
        <ConfirmDialog
          icon={Trash2}
          title={getString("titles_list_delete_title")}
          message={getString("titles_list_delete_body", list.name)}
          confirmLabel={getString("titles_list_delete")}
          cancelLabel={getString("cancel")}
          destructive
          onConfirm={() => {
            setDeleting(false);
            void remove(list.id).then(() => navigate("/library/titles?tab=lists", { replace: true }));
          }}
          onCancel={() => setDeleting(false)}
        />
      ) : null}
    </div>
  );
}
