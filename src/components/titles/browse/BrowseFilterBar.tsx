import { useRef, useState } from "react";

import type { BrowseSort, TitleGenre, TitleKind } from "../../../lib/api/titles";
import { RUNTIMES, runtimeLabel, type BrowseState } from "../../../lib/titles/browseFilters";
import { getString } from "../../../lib/i18n/index";
import { DECADES, SCORE_STEPS, SEARCH_LANGUAGES, VOTE_STEPS, activeTitleFilters, decadeLabel, decadeOf, languageLabel } from "../../../lib/titles/searchFilters";
import { FilterSelect } from "../../ui/FilterSelect";
import { PickColumn, ToggleColumn, toggled } from "../filters/FilterColumns";
import { TitleFilterPanel } from "../filters/TitleFilterPanel";
import { TitleFilterRow } from "../filters/TitleFilterRow";
import { HideWatchedChip } from "../HideWatchedChip";

const PANEL_ID = "browse-filter-panel";

interface BrowseFilterBarProps {
  state: BrowseState;
  onChange: (state: BrowseState) => void;
  /** Whether TMDB filters the whole list, or only years and score apply to what's loaded. */
  filtering: "discover" | "loaded";
  kinds: TitleKind[];
  genres: TitleGenre[];
  hideWatched: { on: boolean; onChange: (on: boolean) => void };
}

/** Filters and sort above a See all list, kept in the page's address. */
export function BrowseFilterBar({ state, onChange, filtering, kinds, genres, hideWatched }: BrowseFilterBarProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { filters } = state;
  const any = getString("titles_filter_any");
  const full = filtering === "discover";
  const setFilters = (patch: Partial<BrowseState["filters"]>) => onChange({ ...state, filters: { ...filters, ...patch } });
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  const names = new Map(genres.map((g) => [g.id, g.name]));
  const chips = activeTitleFilters(filters, (id) => names.get(id)).map((filter) => ({
    key: filter.key,
    label: filter.label,
    onRemove: () => onChange({ ...state, filters: filter.without(filters) }),
  }));
  if (state.runtime) chips.push({ key: "runtime", label: runtimeLabel(state.runtime), onRemove: () => onChange({ ...state, runtime: null }) });
  const sorts: Array<{ value: BrowseSort; label: string }> = [
    { value: "popularity", label: getString("titles_sort_popularity") },
    { value: "score", label: getString("titles_sort_rating") },
    { value: "newest", label: getString("titles_sort_newest") },
  ];
  const offered = genres.filter((g) => kinds.some((kind) => (kind === "movie" ? g.movie : g.tv)));

  return (
    <div className="flex flex-col gap-3">
      <TitleFilterRow
        buttonRef={button}
        panelId={PANEL_ID}
        open={open}
        onToggle={() => setOpen((value) => !value)}
        chips={chips}
        onClearAll={() => onChange({ filters: activeTitleFilters(filters, () => undefined).reduce((f, a) => a.without(f), filters), runtime: null, sort: state.sort })}
        trailing={
          <div className="flex items-center gap-2">
            <HideWatchedChip on={hideWatched.on} onChange={hideWatched.onChange} />
            <FilterSelect label={getString("search_sort_label")} value={state.sort ?? "popularity"} options={sorts} onChange={(sort) => onChange({ ...state, sort: sort === "popularity" ? null : sort })} />
          </div>
        }
      />
      {open ? (
        <TitleFilterPanel id={PANEL_ID} onClose={close}>
          <PickColumn
            title={getString("titles_filter_release")}
            anyLabel={any}
            choices={DECADES.map((d) => ({ value: d.id, label: decadeLabel(d.id) }))}
            value={decadeOf(filters)}
            onPick={(id) => {
              const decade = DECADES.find((d) => d.id === id);
              setFilters({ yearFrom: decade?.from ?? null, yearTo: decade?.to ?? null });
            }}
          />
          <PickColumn
            title={getString("titles_filter_score")}
            anyLabel={any}
            choices={SCORE_STEPS.map((n) => ({ value: n, label: getString("titles_filter_rating_at_least", n) }))}
            value={filters.minRating}
            onPick={(minRating) => setFilters({ minRating })}
          />
          {full ? (
            <>
              <PickColumn
                title={getString("titles_filter_votes")}
                anyLabel={any}
                choices={VOTE_STEPS.map((n) => ({ value: n, label: getString("titles_filter_votes_at_least", new Intl.NumberFormat().format(n)) }))}
                value={filters.minVotes}
                onPick={(minVotes) => setFilters({ minVotes })}
              />
              <PickColumn
                title={getString("titles_runtime")}
                anyLabel={any}
                choices={RUNTIMES.map((r) => ({ value: r.id, label: getString(r.label) }))}
                value={state.runtime}
                onPick={(runtime) => onChange({ ...state, runtime })}
              />
              <PickColumn
                title={getString("titles_filter_language")}
                anyLabel={any}
                choices={SEARCH_LANGUAGES.slice(0, 8).map((code) => ({ value: code, label: languageLabel(code) }))}
                value={filters.language}
                onPick={(language) => setFilters({ language })}
              />
              {offered.length > 0 ? (
                <ToggleColumn
                  wide
                  title={getString("titles_filter_genre")}
                  choices={offered.map((g) => ({ value: g.id, label: g.name }))}
                  values={filters.genres}
                  onToggle={(id) => setFilters({ genres: toggled(filters.genres, id) })}
                />
              ) : null}
            </>
          ) : null}
        </TitleFilterPanel>
      ) : null}
      {!full && (chips.length > 0 || open) ? <p className="text-xs text-chrome-neutral-400">{getString("titles_filter_loaded_hint")}</p> : null}
    </div>
  );
}
