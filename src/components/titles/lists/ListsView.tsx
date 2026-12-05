import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { GripVertical, ListFilter, ListPlus, Plus } from "lucide-react";

import type { TitleList } from "../../../lib/api/titleLists";
import { getPlural, getString } from "../../../lib/i18n/index";
import { resolveDragMove, sortableRowStyle, useListDragSensors } from "../../../lib/sortableList";
import { moveItem } from "../../../lib/titles/titleLists";
import { useTitleListsStore } from "../../../store/useTitleListsStore";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { TextInput } from "../../ui/TextInput";
import { TitlesLoading } from "../TitleStates";
import { ListCover } from "./AddToListDialog";
import { DynamicListCover } from "./DynamicListCover";
import { DynamicListDialog } from "./DynamicListDialog";
import { NEW_RULES } from "../../../lib/titles/dynamicRules";

const MAX_NAME_CHARS = 100;

function ListRow({ list }: { list: TitleList }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: String(list.id) });
  return (
    <li
      ref={setNodeRef}
      style={sortableRowStyle(transform, transition)}
      className={`flex items-center gap-2 rounded-xl pe-2 transition-colors duration-200 ease-out ${
        isDragging ? "relative z-10 bg-surface-container-high" : "hover:bg-surface-row-hover"
      }`}
    >
      <Link
        to={`/titles/lists/${list.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {list.rules ? <DynamicListCover list={{ ...list, rules: list.rules }} /> : <ListCover list={list} className="h-16 w-11" />}
        <span className="min-w-0">
          <span dir="auto" className="block truncate text-base font-medium text-chrome-neutral-100">
            {list.name}
          </span>
          {list.rules ? (
            <span className="block text-xs text-chrome-neutral-400">{getString("titles_dynamic_label")}</span>
          ) : (
            <span className="block text-xs tabular-nums text-chrome-neutral-400">{getPlural("titles_list_count", list.count)}</span>
          )}
        </span>
      </Link>
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={getString("titles_list_drag", list.name)}
        title={getString("titles_list_drag", list.name)}
        className="grid h-9 w-9 shrink-0 cursor-grab touch-none place-items-center rounded-full text-chrome-neutral-500 transition-colors duration-200 ease-out hover:text-chrome-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing"
      >
        <GripVertical size={18} />
      </button>
    </li>
  );
}

/** The viewer's own lists in Library, in their order, with a new list form. */
export function ListsView() {
  const { lists, loaded, load, create, order } = useTitleListsStore();
  const sensors = useListDragSensors();
  const [creating, setCreating] = useState(false);
  const [creatingDynamic, setCreatingDynamic] = useState(false);
  const createDynamic = useTitleListsStore((s) => s.createDynamic);
  const navigate = useNavigate();
  const [name, setName] = useState("");

  useEffect(() => {
    void load();
  }, [load]);

  const ids = lists.map((list) => String(list.id));
  const onDragEnd = (event: DragEndEvent) => {
    const move = resolveDragMove(event, ids);
    if (move) void order(moveItem(lists, move[0], move[1]).map((list) => list.id));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    if (await create(name.trim())) {
      setName("");
      setCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {creating ? (
        <form onSubmit={(event) => void submit(event)} className="flex w-full max-w-xl flex-wrap items-center gap-2">
          <TextInput
            autoFocus
            value={name}
            maxLength={MAX_NAME_CHARS}
            onChange={setName}
            placeholder={getString("titles_list_name_placeholder")}
            aria-label={getString("titles_list_name")}
            className="min-w-0 flex-1 py-2"
          />
          <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(false)}>
            {getString("cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={!name.trim()}>
            {getString("titles_list_create")}
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="tonal" onClick={() => setCreating(true)}>
            <Plus size={16} />
            {getString("titles_list_new")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setCreatingDynamic(true)}>
            <ListFilter size={16} />
            {getString("titles_dynamic_new")}
          </Button>
        </div>
      )}
      {!loaded ? (
        <TitlesLoading rows={1} />
      ) : lists.length === 0 ? (
        <EmptyState icon={ListPlus} title={getString("titles_lists_empty_title")} body={getString("titles_lists_empty_body")} />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ul aria-label={getString("titles_lists")} className="flex max-w-3xl flex-col gap-1">
              {lists.map((list) => (
                <ListRow key={list.id} list={list} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      {creatingDynamic && (
        <DynamicListDialog
          title={getString("titles_dynamic_new")}
          name=""
          rules={NEW_RULES}
          onSave={async (listName, rules) => {
            const made = await createDynamic(listName, rules);
            if (made) navigate(`/titles/lists/${made.id}`);
            return made !== null;
          }}
          onClose={() => setCreatingDynamic(false)}
        />
      )}
    </div>
  );
}
