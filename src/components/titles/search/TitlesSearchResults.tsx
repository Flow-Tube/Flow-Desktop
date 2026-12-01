import { useEffect, useMemo, useState } from "react";
import { SearchX } from "lucide-react";

import { getTitleGenres, type TitleGenre, type TitleSearchFilters } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { personPath } from "../../../lib/titles/paths";
import { rememberFilters, rememberedFilters } from "../../../lib/titles/searchFilterMemory";
import { sortTitles, type TitleSearchSort } from "../../../lib/titles/searchFilters";
import { useTitleSearch } from "../../../lib/titles/useTitleSearch";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { EmptyState } from "../../ui/EmptyState";
import { LoadMoreRow } from "../../ui/LoadMoreRow";
import { ShelfScroller } from "../../ui/ShelfScroller";
import { PersonCard } from "../details/PersonCard";
import { TitleGrid } from "../TitleGrid";
import { posterId } from "../TitlePosterCard";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../TitleStates";
import { TitlesSearchControlBar } from "./TitlesSearchControlBar";

function useGenres() {
  const [genres, setGenres] = useState<TitleGenre[]>([]);
  useEffect(() => {
    let current = true;
    getTitleGenres().then(
      (list) => current && setGenres(list),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return genres;
}

/** The Search page's Movies & TV results: people, then titles, with filters. */
export function TitlesSearchResults({ query }: { query: string }) {
  const [filters, setFiltersState] = useState<TitleSearchFilters>(() => rememberedFilters("all"));
  const sort = (filters.sort ?? "relevance") as TitleSearchSort;
  const genres = useGenres();
  const setFilters = (next: TitleSearchFilters) => {
    setFiltersState(next);
    rememberFilters(next);
  };
  // Results sort on the source's side only for anime; the rest sort what came back.
  const search = useTitleSearch(query, filters.kind === "anime" ? filters : { ...filters, sort: null });
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const items = useMemo(() => sortTitles(search.items, sort), [search.items, sort]);
  // TMDB lists anyone whose name matches; the ones with a photo are nearly always the ones meant.
  const people = useMemo(() => [...search.people].sort((a, b) => Number(!a.profile) - Number(!b.profile)), [search.people]);
  const empty = !search.loading && !search.error && items.length === 0 && search.people.length === 0 && search.last !== null;

  return (
    <div className="flex flex-col gap-8">
      <TitlesSearchControlBar
        query={query}
        filters={filters}
        onFilters={setFilters}
        onKind={(kind) => setFiltersState(rememberedFilters(kind))}
        sort={sort}
        onSort={(next) => setFilters({ ...filters, sort: next })}
        genres={genres}
      />
      {items.length > 0 ? (
        <section className="flex flex-col gap-3">
          <TitleGrid items={items} savedIds={savedIds} idOf={posterId} />
        </section>
      ) : null}
      {search.error && items.length === 0 ? (
        <TitlesError error={search.error} onRetry={search.retry} />
      ) : empty ? (
        <EmptyState icon={SearchX} title={getString("titles_search_empty_title")} body={getString("titles_search_empty_body")} />
      ) : !search.last ? (
        <TitlesLoading rows={1} />
      ) : (
        <LoadMoreRow
          hasMore={search.hasMore}
          loading={search.loading}
          failed={search.error !== null}
          onLoadMore={search.loadMore}
          loadingText={getString("loading")}
          failedText={getString("titles_error_generic_title")}
        />
      )}
      {search.people.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_search_people")}</h2>
          <ShelfScroller className="hide-scrollbar -mx-3 flex snap-x scroll-px-3 gap-4 px-3 pb-2">
            {people.map((person) => (
              <PersonCard key={person.id} name={person.name} role={person.knownFor.join(", ") || person.department || null} image={person.profile} to={personPath(person.id)} />
            ))}
          </ShelfScroller>
        </section>
      ) : null}
      <TmdbAttribution />
    </div>
  );
}
