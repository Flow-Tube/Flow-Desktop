import { useEffect, useMemo, useState } from "react";

import { CategoryChips } from "../components/layout/CategoryChips";
import { TitleGrid } from "../components/titles/TitleGrid";
import { posterId } from "../components/titles/TitlePosterCard";
import { TitlesLoading, WatchlistEmpty } from "../components/titles/TitleStates";
import { Select } from "../components/ui/Select";
import { getString } from "../lib/i18n/index";
import { sortedWatchlist, type WatchlistKind, type WatchlistOrder } from "../lib/titles/watchlist";
import { useTitlesStore } from "../store/useTitlesStore";

// Every title here is saved, so no poster needs the saved mark.
const NONE: ReadonlySet<string> = new Set();
const ORDERS: WatchlistOrder[] = ["added", "title", "year"];
const ORDER_LABELS = {
  added: "titles_library_sort_added",
  title: "titles_library_sort_title",
  year: "titles_library_sort_year",
} as const;

/** The whole Movies & TV watchlist, behind the Library shelf's View all. */
export default function TitlesLibrary() {
  const library = useTitlesStore((s) => s.library);
  const loaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const [order, setOrder] = useState<WatchlistOrder>("added");
  const [kind, setKind] = useState<WatchlistKind>("all");

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const kinds: Array<{ id: WatchlistKind; label: string }> = [
    { id: "all", label: getString("history_filter_all") },
    { id: "movie", label: getString("titles_section_movies") },
    { id: "tv", label: getString("titles_section_shows") },
  ];
  const shown = useMemo(() => sortedWatchlist(library, kind, order), [library, kind, order]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">{getString("library_titles_watchlist_label")}</h1>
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
        </div>
        {!loaded ? (
          <TitlesLoading rows={2} />
        ) : library.length === 0 ? (
          <WatchlistEmpty />
        ) : (
          <TitleGrid items={shown} savedIds={NONE} idOf={posterId} />
        )}
      </div>
    </div>
  );
}
