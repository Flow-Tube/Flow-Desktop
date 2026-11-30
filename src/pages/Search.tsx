import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { VideoSummary } from "../types/video";
import { useCombinedSearch } from "../lib/useCombinedSearch";
import { currentFilterState, useSearchFilterMemory } from "../lib/useSearchFilterMemory";
import { SearchControlBar } from "../components/search/SearchControlBar";
import { SearchResults } from "../components/search/SearchResults";
import { SearchHome } from "../components/search/SearchHome";
import type { SearchLayout } from "../components/search/results/VideoResults";
import { usePreference } from "../lib/usePreference";
import { SETTINGS } from "../lib/settings/schema";
import { TitlesSearchResults } from "../components/titles/search/TitlesSearchResults";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { getString } from "../lib/i18n/index";
import { useTitlesEnabled } from "../lib/titles/useTitlesEnabled";

interface SearchProps {
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
}


type Scope = "youtube" | "titles";

/** YouTube or Movies & TV results for the same words, shown only while Movies & TV is on. */
function ScopeSwitch({ scope, query }: { scope: Scope; query: string }) {
  const navigate = useNavigate();
  return (
    <div className="pt-4">
      <SegmentedControl<Scope>
        label={getString("titles_search_scope_label")}
        value={scope}
        options={[
          { value: "youtube", label: getString("titles_search_youtube") },
          { value: "titles", label: getString("titles_search_scope") },
        ]}
        onChange={(next) => navigate(`/search?q=${encodeURIComponent(query)}${next === "titles" ? "&scope=titles" : ""}`, { replace: true })}
      />
    </div>
  );
}

export function Search(props: SearchProps) {
  const [searchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const titlesEnabled = useTitlesEnabled();
  const scope: Scope = titlesEnabled && searchParams.get("scope") === "titles" ? "titles" : "youtube";
  const scopeSwitch = titlesEnabled && query.trim() ? <ScopeSwitch scope={scope} query={query} /> : null;
  if (scope === "titles") {
    return (
      <div className="grow overflow-y-auto">
        <div className="mx-auto flex w-full max-w-400 flex-col gap-6 px-8 pb-20">
          {scopeSwitch}
          <TitlesSearchResults key={query} query={query} />
        </div>
      </div>
    );
  }
  return <YoutubeSearch {...props} query={query} header={scopeSwitch} />;
}

/** YouTube and YouTube Music results, as before Movies & TV; `header` sits above them. */
function YoutubeSearch({ onPlay, onAddToQueue, query, header }: SearchProps & { query: string; header: ReactNode }) {

  const search = useCombinedSearch({ query });
  const changeFilters = useSearchFilterMemory(search, query);
  const state = currentFilterState(search);
  const [storedLayout, setLayout] = usePreference(SETTINGS.SEARCH_RESULTS_LAYOUT);
  const layout: SearchLayout = storedLayout === "grid" ? "grid" : "list";

  return (
    <div className="grow overflow-y-auto">
      <div className="mx-auto w-full max-w-400 px-8 pb-20">
        {header}
        {query.trim() ? (
          <>
            <SearchControlBar
              filterType={search.filterType}
              onFilterChange={(category) => changeFilters({ ...state, category })}
              sortBy={search.sortBy}
              onSortChange={(sortBy) => changeFilters({ ...state, sortBy })}
              filters={search.filters}
              onFiltersChange={(filters) => changeFilters({ ...state, filters })}
              offeredMusicFilters={search.offeredMusicFilters}
              layout={layout}
              onLayoutChange={setLayout}
            />
            <SearchResults
              search={{ ...search, setFilterType: (category) => changeFilters({ ...state, category }) }}
              layout={layout}
              onFiltersChange={(filters) => changeFilters({ ...state, filters })}
              onPlayVideo={onPlay}
              onAddToQueue={onAddToQueue}
            />
          </>
        ) : (
          <SearchHome />
        )}
      </div>
    </div>
  );
}

export default Search;
