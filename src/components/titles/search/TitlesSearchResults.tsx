import { useEffect, useMemo, useState } from "react";
import { SearchX } from "lucide-react";

import { getTitleGenres, type TitleSearchFilters, type TitleSearchKind } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { personPath } from "../../../lib/titles/paths";
import { SEARCH_LANGUAGES, hasFilters, languageLabel, searchYears, sortTitles, type TitleSearchSort } from "../../../lib/titles/searchFilters";
import { NO_FILTERS, useTitleSearch } from "../../../lib/titles/useTitleSearch";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { LoadMoreRow } from "../../ui/LoadMoreRow";
import { Select } from "../../ui/Select";
import { ShelfScroller } from "../../ui/ShelfScroller";
import { PersonCard } from "../details/PersonCard";
import { TitleGrid } from "../TitleGrid";
import { posterId } from "../TitlePosterCard";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../TitleStates";

const KINDS: Array<{ value: TitleSearchKind; label: Parameters<typeof getString>[0] }> = [
  { value: "all", label: "titles_filter_all" },
  { value: "movie", label: "titles_filter_movies" },
  { value: "tv", label: "titles_filter_shows" },
  { value: "anime", label: "titles_filter_anime" },
  { value: "people", label: "titles_filter_people" },
];
const RATINGS = [5, 6, 7, 8, 9];
const ANY = "";

function useGenres() {
  const [genres, setGenres] = useState<Array<{ id: number; name: string }>>([]);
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

function FilterBar({
  filters,
  onChange,
  sort,
  onSort,
}: {
  filters: TitleSearchFilters;
  onChange: (filters: TitleSearchFilters) => void;
  sort: TitleSearchSort;
  onSort: (sort: TitleSearchSort) => void;
}) {
  const genres = useGenres();
  const years = useMemo(() => searchYears(), []);
  const set = (patch: Partial<TitleSearchFilters>) => onChange({ ...filters, ...patch });
  const people = filters.kind === "people";
  const anime = filters.kind === "anime";
  const yearOptions = (any: string) => [{ value: ANY, label: any }, ...years.map((y) => ({ value: String(y), label: String(y) }))];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Select value={filters.kind} onChange={(value) => set({ kind: value as TitleSearchKind })} options={KINDS.map((k) => ({ value: k.value, label: getString(k.label) }))} className="w-40" />
      {!people && !anime && genres.length > 0 ? (
        <Select
          value={filters.genres[0] ? String(filters.genres[0]) : ANY}
          onChange={(value) => set({ genres: value ? [Number(value)] : [] })}
          options={[{ value: ANY, label: getString("titles_filter_any_genre") }, ...genres.map((g) => ({ value: String(g.id), label: g.name }))]}
          className="w-44"
        />
      ) : null}
      {!people ? (
        <>
          <Select value={filters.yearFrom ? String(filters.yearFrom) : ANY} onChange={(value) => set({ yearFrom: value ? Number(value) : null })} options={yearOptions(getString("titles_filter_year_from"))} className="w-36" />
          <Select value={filters.yearTo ? String(filters.yearTo) : ANY} onChange={(value) => set({ yearTo: value ? Number(value) : null })} options={yearOptions(getString("titles_filter_year_to"))} className="w-36" />
          <Select
            value={filters.minRating ? String(filters.minRating) : ANY}
            onChange={(value) => set({ minRating: value ? Number(value) : null })}
            options={[{ value: ANY, label: getString("titles_filter_any_rating") }, ...RATINGS.map((r) => ({ value: String(r), label: getString("titles_filter_rating_at_least", r) }))]}
            className="w-36"
          />
        </>
      ) : null}
      {!people && !anime ? (
        <Select
          value={filters.language ?? ANY}
          onChange={(value) => set({ language: value || null })}
          options={[{ value: ANY, label: getString("titles_filter_any_language") }, ...SEARCH_LANGUAGES.map((code) => ({ value: code, label: languageLabel(code) }))]}
          className="w-44"
        />
      ) : null}
      {!people ? (
        <Select
          value={sort}
          onChange={(value) => onSort(value as TitleSearchSort)}
          options={[
            { value: "relevance", label: getString("titles_sort_relevance") },
            { value: "rating", label: getString("titles_sort_rating") },
            { value: "newest", label: getString("titles_sort_newest") },
          ]}
          className="w-40"
        />
      ) : null}
      {hasFilters(filters) ? (
        <Button type="button" variant="tonal" size="sm" onClick={() => onChange({ ...NO_FILTERS, kind: filters.kind })} className="focus-visible:ring-2 focus-visible:ring-primary">
          {getString("titles_filter_reset")}
        </Button>
      ) : null}
    </div>
  );
}

/** The Search page's Movies & TV results: people, then titles, with filters. */
export function TitlesSearchResults({ query }: { query: string }) {
  const [filters, setFilters] = useState<TitleSearchFilters>(NO_FILTERS);
  const [sort, setSort] = useState<TitleSearchSort>("relevance");
  const search = useTitleSearch(query, filters);
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const items = useMemo(() => sortTitles(search.items, sort), [search.items, sort]);
  // TMDB lists anyone whose name matches; the ones with a photo are nearly always the ones meant.
  const people = useMemo(() => [...search.people].sort((a, b) => Number(!a.profile) - Number(!b.profile)), [search.people]);
  const empty = !search.loading && !search.error && items.length === 0 && search.people.length === 0 && search.last !== null;

  return (
    <div className="flex flex-col gap-8">
      <FilterBar filters={filters} onChange={setFilters} sort={sort} onSort={setSort} />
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
