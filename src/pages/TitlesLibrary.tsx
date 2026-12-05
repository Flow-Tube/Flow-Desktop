import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Bookmark, ListChecks, ListPlus, NotebookPen, Upload } from "lucide-react";

import { CategoryChips } from "../components/layout/CategoryChips";
import { TitleGrid } from "../components/titles/TitleGrid";
import { posterId } from "../components/titles/TitlePosterCard";
import { TitlesLoading } from "../components/titles/TitleStates";
import { ListsView } from "../components/titles/lists/ListsView";
import { DiaryView } from "../components/titles/tracker/DiaryView";
import { STATUS_ICONS, statusLabel } from "../components/titles/tracker/trackStatus";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { IconButton } from "../components/ui/IconButton";
import { SelectionBar } from "../components/ui/SelectionBar";
import { ShelfActionButton } from "../components/ui/ShelfActionButton";
import { PickForMeButton } from "../components/titles/pick/PickForMeButton";
import { Select } from "../components/ui/Select";
import { UnderlineTabs } from "../components/ui/UnderlineTabs";
import { TRACK_STATUSES, type TrackStatus } from "../lib/api/titleTracker";
import { getPlural, getString } from "../lib/i18n/index";
import { listItemOf } from "../lib/titles/titleLists";
import { sortedWatchlist, type WatchlistKind, type WatchlistOrder } from "../lib/titles/watchlist";
import { useTitleListsStore } from "../store/useTitleListsStore";
import { useTitlesStore } from "../store/useTitlesStore";
import { changePosterAction } from "../lib/titles/posters";
import { TITLE_IMPORT_ANCHOR } from "../components/titles/import/TitleImportSection";

const IMPORT_PAGE = `/settings/import#${TITLE_IMPORT_ANCHOR}`;

type LibraryTab = "all" | TrackStatus | "lists" | "diary";

const ORDERS: WatchlistOrder[] = ["added", "title", "year"];
const ORDER_LABELS = {
  added: "titles_library_sort_added",
  title: "titles_library_sort_title",
  year: "titles_library_sort_year",
} as const;
const EMPTY_BODIES = {
  all: "titles_watchlist_empty_body",
  watching: "titles_status_empty_watching",
  plan: "titles_status_empty_plan",
  paused: "titles_status_empty_paused",
  dropped: "titles_status_empty_dropped",
  completed: "titles_status_empty_completed",
} as const;

function tabOf(value: string | null): LibraryTab {
  return value === "diary" || value === "lists" || TRACK_STATUSES.includes(value as TrackStatus) ? (value as LibraryTab) : "all";
}

/** Every tracked movie and show by status, and the watch diary, behind the Library shelf's View all. */
export default function TitlesLibrary() {
  const library = useTitlesStore((s) => s.library);
  const loaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = tabOf(params.get("tab"));
  const [order, setOrder] = useState<WatchlistOrder>("added");
  const [kind, setKind] = useState<WatchlistKind>("all");
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const openAddToList = useTitleListsStore((s) => s.openAdd);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const kinds: Array<{ id: WatchlistKind; label: string }> = [
    { id: "all", label: getString("history_filter_all") },
    { id: "movie", label: getString("titles_section_movies") },
    { id: "tv", label: getString("titles_section_shows") },
  ];
  const inTab = useMemo(() => (tab === "all" || tab === "diary" || tab === "lists" ? library : library.filter((entry) => entry.status === tab)), [library, tab]);
  const shown = useMemo(() => sortedWatchlist(inTab, kind, order), [inTab, kind, order]);
  // On "All" each poster shows its status; on a status tab they would all show the same one.
  const marked = useMemo(() => new Set(tab === "all" ? library.map(posterId) : []), [library, tab]);
  const EmptyIcon = tab === "all" || tab === "diary" || tab === "lists" ? Bookmark : STATUS_ICONS[tab];
  const picked = selected ? shown.filter((entry) => selected.has(posterId(entry))) : [];
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">{getString("library_titles_label")}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <PickForMeButton source="plan" />
            <ShelfActionButton label={getString("titles_import_from_apps")} onClick={() => navigate(IMPORT_PAGE)} />
            <ShelfActionButton label={getString("titles_calendar")} onClick={() => navigate("/titles/calendar")} />
          </div>
        </div>
        <UnderlineTabs
          label={getString("library_titles_label")}
          active={tab}
          onChange={(next) => {
            setSelected(null);
            setParams(next === "all" ? {} : { tab: next }, { replace: true });
          }}
          groups={[
            {
              key: "status",
              tabs: [{ key: "all", label: getString("history_filter_all") }, ...TRACK_STATUSES.map((status) => ({ key: status, label: statusLabel(status) }))],
            },
            { key: "lists", label: getString("titles_lists"), icon: <ListPlus size={16} />, tabs: [{ key: "lists", label: getString("titles_lists") }] },
            { key: "diary", label: getString("titles_diary"), icon: <NotebookPen size={16} />, tabs: [{ key: "diary", label: getString("titles_diary") }] },
          ]}
          className="border-b border-outline-soft"
        />
        {tab === "diary" ? (
          <DiaryView />
        ) : tab === "lists" ? (
          <ListsView />
        ) : (
          <>
            {selected ? (
              <SelectionBar
                summary={getPlural("playlist_selected_count", picked.length)}
                hasSelection={picked.length > 0}
                allSelected={picked.length === shown.length && shown.length > 0}
                onToggleAll={() => setSelected(picked.length === shown.length ? new Set() : new Set(shown.map(posterId)))}
                onDone={() => setSelected(null)}
                actions={[
                  {
                    key: "add-to-list",
                    icon: <ListPlus size={16} />,
                    label: getString("titles_add_to_custom_list"),
                    onClick: () => {
                      openAddToList(picked.map(listItemOf));
                      setSelected(null);
                    },
                  },
                ]}
              />
            ) : (
            <div className="flex flex-col gap-4 md:flex-row md:items-center">
              <Select
                value={order}
                onChange={(value) => setOrder(value as WatchlistOrder)}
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
            {!loaded ? (
              <TitlesLoading rows={2} />
            ) : shown.length === 0 ? (
              <EmptyState icon={EmptyIcon} title={getString("titles_status_empty_title")} body={getString(EMPTY_BODIES[tab])}>
                {tab === "all" && library.length === 0 && (
                  <Button type="button" variant="tonal" size="sm" onClick={() => navigate(IMPORT_PAGE)}>
                    <Upload size={14} />
                    {getString("titles_import_from_apps")}
                  </Button>
                )}
              </EmptyState>
            ) : (
              <TitleGrid items={shown} savedIds={marked} idOf={posterId} selection={selected ? { selected, onToggle: toggle } : null} actionsOf={(item) => [changePosterAction(item)]} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
