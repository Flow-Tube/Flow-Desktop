import { useEffect, useState, type FormEvent } from "react";
import { Film, ListPlus, Plus } from "lucide-react";

import { getListMemberships, type ListItem, type TitleList } from "../../../lib/api/titleLists";
import { getPlural, getString } from "../../../lib/i18n/index";
import { useImageFallback } from "../../../lib/useImageFallback";
import { useTitleListsStore } from "../../../store/useTitleListsStore";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { InfoDialog } from "../../ui/InfoDialog";
import { TextInput } from "../../ui/TextInput";

const MAX_NAME_CHARS = 100;

export function ListCover({ list, className = "h-14 w-10" }: { list: Pick<TitleList, "covers" | "name">; className?: string }) {
  const { src, onError } = useImageFallback([list.covers[0] ?? null]);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-md bg-surface-container-high text-chrome-neutral-500 ${className}`}>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" /> : <Film size={18} />}
    </span>
  );
}

/**
 * Puts titles in the viewer's lists. One title gets a box per list, ticked where it already is;
 * several at once go to the list clicked. A new list can be made here, holding the titles.
 */
function AddToListDialog({ items, onClose }: { items: ListItem[]; onClose: () => void }) {
  const { lists, loaded, load, create, addItems, removeItems } = useTitleListsStore();
  const single = items.length === 1 ? items[0]! : null;
  const [inLists, setInLists] = useState<Set<number> | null>(single ? null : new Set());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!single) return;
    let live = true;
    getListMemberships(single.id)
      .then((ids) => live && setInLists(new Set(ids)))
      .catch(() => live && setInLists(new Set()));
    return () => {
      live = false;
    };
  }, [single]);

  const toggle = async (list: TitleList, on: boolean) => {
    if (!single || !inLists) return;
    const next = new Set(inLists);
    if (on) next.add(list.id);
    else next.delete(list.id);
    setInLists(next);
    const saved = on ? await addItems(list.id, items) : await removeItems(list.id, [single.id]);
    if (!saved) setInLists(inLists);
    else if (!on) useUiStore.getState().showToast({ variant: "info", message: getString("titles_list_removed", list.name) });
  };
  const addAll = async (list: TitleList) => {
    if (await addItems(list.id, items)) onClose();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const list = await create(trimmed, items);
    if (!list) return;
    useUiStore.getState().showToast({ variant: "info", message: getPlural("titles_list_added", items.length, list.name) });
    onClose();
  };

  return (
    <InfoDialog title={getString("titles_add_to_list_title")} closeLabel={getString("close")} onClose={onClose}>
      <p dir="auto" className="-mt-2 mb-3 line-clamp-1 text-sm text-chrome-neutral-400">
        {single ? single.title : getPlural("playlist_selected_count", items.length)}
      </p>
      <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {!loaded || inLists === null ? (
          <p className="px-2 py-6 text-center text-sm text-chrome-neutral-500">{getString("loading")}</p>
        ) : lists.length === 0 && !creating ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-soft px-4 py-8 text-center">
            <ListPlus className="h-6 w-6 text-chrome-neutral-500" />
            <p className="text-sm text-chrome-neutral-400">{getString("titles_lists_empty_body")}</p>
          </div>
        ) : (
          lists.filter((list) => !list.rules).map((list) => {
            const label = (
              <span className="flex min-w-0 items-center gap-3">
                <ListCover list={list} />
                <span className="min-w-0">
                  <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">
                    {list.name}
                  </span>
                  <span className="block text-xs tabular-nums text-chrome-neutral-500">{getPlural("titles_list_count", list.count)}</span>
                </span>
              </span>
            );
            return single ? (
              <Checkbox
                key={list.id}
                checked={inLists.has(list.id)}
                onChange={(on) => void toggle(list, on)}
                className="rounded-lg p-2 transition-colors duration-200 ease-out hover:bg-surface-container-high"
              >
                {label}
              </Checkbox>
            ) : (
              <button
                key={list.id}
                type="button"
                onClick={() => void addAll(list)}
                className="flex items-center rounded-lg p-2 text-start transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {label}
              </button>
            );
          })
        )}
      </div>
      {creating ? (
        <form onSubmit={(event) => void submit(event)} className="mt-3 flex flex-col gap-2">
          <TextInput
            autoFocus
            value={name}
            maxLength={MAX_NAME_CHARS}
            onChange={setName}
            placeholder={getString("titles_list_name_placeholder")}
            aria-label={getString("titles_list_name")}
          />
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(false)}>
              {getString("cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={!name.trim()}>
              {getString("titles_list_create")}
            </Button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="mt-3 flex w-full items-center gap-3 rounded-lg p-2 text-start text-sm font-medium text-[var(--color-primary)] transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-surface-container-high">
            <Plus size={18} />
          </span>
          {getString("titles_list_new")}
        </button>
      )}
    </InfoDialog>
  );
}

/** The add-to-list dialog, wherever it was opened from. */
export function AddToListHost() {
  const adding = useTitleListsStore((s) => s.adding);
  const closeAdd = useTitleListsStore((s) => s.closeAdd);
  return adding ? <AddToListDialog items={adding} onClose={closeAdd} /> : null;
}
