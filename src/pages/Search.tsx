import type { ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import type { VideoSummary } from "../types/video";
import { useCombinedSearch } from "../lib/useCombinedSearch";
import { currentFilterState, useInitialSearchFilters, useSearchFilterMemory } from "../lib/useSearchFilterMemory";
import { SearchControlBar } from "../components/search/SearchControlBar";
import { SearchResults } from "../components/search/SearchResults";
import { SearchHome } from "../components/search/SearchHome";
import type { SearchLayout } from "../components/search/results/VideoResults";
import { usePreference } from "../lib/usePreference";
import { SETTINGS } from "../lib/settings/schema";
import { TitlesSearchResults } from "../components/titles/search/TitlesSearchResults";
import { SearchScopeToggle } from "../components/titles/search/SearchScopeToggle";
import { useTitlesEnabled } from "../lib/titles/useTitlesEnabled";
import { searchTeaches } from "../lib/titles/searchScope";

interface SearchProps {
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
}


export function Search(props: SearchProps) {
  const [searchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const titlesEnabled = useTitlesEnabled();
  if (titlesEnabled && searchParams.get("scope") === "titles") {
    return (
      <div className="grow overflow-y-auto">
        <div className="mx-auto flex w-full max-w-400 flex-col gap-6 px-8 pb-20">
          <TitlesSearchResults key={query} query={query} />
        </div>
      </div>
    );
  }
  // The same words on the Movies & TV side, while it is on.
  const tabsEnd = titlesEnabled ? <SearchScopeToggle scope="youtube" query={query} /> : null;
  return <YoutubeSearch {...props} query={query} tabsEnd={tabsEnd} />;
}

/** YouTube and YouTube Music results, as before Movies & TV; `tabsEnd` sits at the end of the tabs. */
function YoutubeSearch({ onPlay, onAddToQueue, query, tabsEnd }: SearchProps & { query: string; tabsEnd: ReactNode }) {

  const location = useLocation();
  const initialState = useInitialSearchFilters();
  const search = useCombinedSearch({ query, initialState, learn: searchTeaches(location.search) });
  const changeFilters = useSearchFilterMemory(search, query);
  const state = currentFilterState(search);
  const [storedLayout, setLayout] = usePreference(SETTINGS.SEARCH_RESULTS_LAYOUT);
  const layout: SearchLayout = storedLayout === "grid" ? "grid" : "list";

  return (
    <div className="grow overflow-y-auto">
      <div className="mx-auto w-full max-w-400 px-8">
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
              tabsEnd={tabsEnd}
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
