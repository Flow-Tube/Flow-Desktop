import { useRef, useState } from "react";

import type { TitleGenre, TitleSearchFilters, TitleSearchKind } from "../../../lib/api/titles";
import { getString, type StringKey } from "../../../lib/i18n/index";
import {
  ANIME_FORMATS,
  ANIME_GENRES,
  ANIME_SEASONS,
  ANIME_STATUSES,
  DECADES,
  SCORE_STEPS,
  SEARCH_LANGUAGES,
  VOTE_STEPS,
  activeTitleFilters,
  decadeLabel,
  decadeOf,
  languageLabel,
  type TitleSearchSort,
} from "../../../lib/titles/searchFilters";
import { enumWords } from "../../../lib/titles/titleFacts";
import { FilterSelect } from "../../ui/FilterSelect";
import { UnderlineTabs } from "../../ui/UnderlineTabs";
import { PickColumn, ToggleColumn, toggled } from "../filters/FilterColumns";
import { TitleFilterPanel } from "../filters/TitleFilterPanel";
import { TitleFilterRow } from "../filters/TitleFilterRow";
import { SearchScopeToggle } from "./SearchScopeToggle";

const KINDS: Array<{ key: TitleSearchKind; label: StringKey }> = [
  { key: "all", label: "titles_filter_all" },
  { key: "movie", label: "titles_filter_movies" },
  { key: "tv", label: "titles_filter_shows" },
  { key: "anime", label: "titles_filter_anime" },
  { key: "people", label: "titles_filter_people" },
];

interface Props {
  query: string;
  filters: TitleSearchFilters;
  onFilters: (filters: TitleSearchFilters) => void;
  onKind: (kind: TitleSearchKind) => void;
  sort: TitleSearchSort;
  onSort: (sort: TitleSearchSort) => void;
  genres: TitleGenre[];
}

function Columns({ filters, onFilters, genres }: Pick<Props, "filters" | "onFilters" | "genres">) {
  const any = getString("titles_filter_any");
  const set = (patch: Partial<TitleSearchFilters>) => onFilters({ ...filters, ...patch });
  const decade = (
    <PickColumn
      title={getString("titles_filter_release")}
      anyLabel={any}
      choices={DECADES.map((d) => ({ value: d.id, label: decadeLabel(d.id) }))}
      value={decadeOf(filters)}
      onPick={(id) => {
        const d = DECADES.find((x) => x.id === id);
        set({ yearFrom: d?.from ?? null, yearTo: d?.to ?? null });
      }}
    />
  );
  const score = (
    <PickColumn
      title={getString("titles_filter_score")}
      anyLabel={any}
      choices={SCORE_STEPS.map((n) => ({ value: n, label: getString("titles_filter_rating_at_least", n) }))}
      value={filters.minRating}
      onPick={(minRating) => set({ minRating })}
    />
  );
  if (filters.kind === "anime") {
    return (
      <>
        <ToggleColumn
          title={getString("titles_filter_format")}
          choices={ANIME_FORMATS.map((f) => ({ value: f, label: enumWords(f) ?? f }))}
          values={filters.formats}
          onToggle={(f) => set({ formats: toggled(filters.formats, f) })}
        />
        <PickColumn
          title={getString("titles_filter_status")}
          anyLabel={any}
          choices={ANIME_STATUSES.map((s) => ({ value: s.id, label: getString(s.label) }))}
          value={filters.status}
          onPick={(status) => set({ status })}
        />
        <PickColumn
          title={getString("titles_filter_season")}
          anyLabel={any}
          choices={ANIME_SEASONS.map((s) => ({ value: s.id, label: getString(s.label) }))}
          value={filters.season}
          onPick={(season) => set({ season })}
        />
        {decade}
        {score}
        <ToggleColumn
          wide
          title={getString("titles_filter_genre")}
          choices={ANIME_GENRES.map((g) => ({ value: g, label: g }))}
          values={filters.animeGenres}
          onToggle={(g) => set({ animeGenres: toggled(filters.animeGenres, g) })}
        />
      </>
    );
  }
  return (
    <>
      {decade}
      {score}
      <PickColumn
        title={getString("titles_filter_votes")}
        anyLabel={any}
        choices={VOTE_STEPS.map((n) => ({ value: n, label: getString("titles_filter_votes_at_least", new Intl.NumberFormat().format(n)) }))}
        value={filters.minVotes}
        onPick={(minVotes) => set({ minVotes })}
      />
      <PickColumn
        title={getString("titles_filter_language")}
        anyLabel={any}
        choices={SEARCH_LANGUAGES.slice(0, 8).map((code) => ({ value: code, label: languageLabel(code) }))}
        value={filters.language}
        onPick={(language) => set({ language })}
      />
      {genres.length > 0 ? (
        <ToggleColumn
          wide
          title={getString("titles_filter_genre")}
          choices={genres.filter((g) => (filters.kind === "movie" ? g.movie : filters.kind === "tv" ? g.tv : true)).map((g) => ({ value: g.id, label: g.name }))}
          values={filters.genres}
          onToggle={(id) => set({ genres: toggled(filters.genres, id) })}
        />
      ) : null}
    </>
  );
}

/** The Search page's Movies & TV bar: type tabs, the Filters button with what's on, sort and the scope toggle. */
export function TitlesSearchControlBar({ query, filters, onFilters, onKind, sort, onSort, genres }: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const names = new Map(genres.map((g) => [g.id, g.name]));
  const active = activeTitleFilters(filters, (id) => names.get(id));
  const people = filters.kind === "people";
  const sorts: Array<{ value: TitleSearchSort; label: string }> = [
    { value: "relevance", label: getString("titles_sort_relevance") },
    ...(filters.kind === "anime" ? [{ value: "popularity" as const, label: getString("titles_sort_popularity") }] : []),
    { value: "score", label: getString("titles_sort_rating") },
    { value: "newest", label: getString("titles_sort_newest") },
  ];

  return (
    <div className="sticky top-0 z-20 -mx-8 mb-2 flex flex-col bg-background px-8">
      <div className="-mx-8 flex items-center gap-3 border-b border-outline-soft px-8">
        <div className="min-w-0 flex-1">
          <UnderlineTabs
            label={getString("search_tabs_label")}
            groups={[{ key: "titles", tabs: KINDS.map((k) => ({ key: k.key, label: getString(k.label) })) }]}
            active={filters.kind}
            onChange={(kind) => {
              setOpen(false);
              onKind(kind);
            }}
          />
        </div>
        <SearchScopeToggle scope="titles" query={query} />
      </div>
      {!people ? (
        <div className="flex flex-col gap-3 py-3">
          <TitleFilterRow
            buttonRef={button}
            panelId="titles-filter-panel"
            open={open}
            onToggle={() => setOpen((value) => !value)}
            chips={active.map((filter) => ({ key: filter.key, label: filter.label, onRemove: () => onFilters(filter.without(filters)) }))}
            onClearAll={() => onFilters(active.reduce((f, a) => a.without(f), filters))}
            trailing={<FilterSelect label={getString("search_sort_label")} value={sort} options={sorts} onChange={onSort} />}
          />
          {open ? (
            <TitleFilterPanel id="titles-filter-panel" onClose={close}>
              <Columns filters={filters} onFilters={onFilters} genres={genres} />
            </TitleFilterPanel>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
