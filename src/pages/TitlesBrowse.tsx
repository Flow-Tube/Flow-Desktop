import { useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { SearchX } from "lucide-react";

import { BrowseFilterBar } from "../components/titles/browse/BrowseFilterBar";
import { rowTitle } from "../components/titles/rowTitles";
import { TitleGrid } from "../components/titles/TitleGrid";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../components/titles/TitleStates";
import { posterId } from "../components/titles/TitlePosterCard";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadMoreRow } from "../components/ui/LoadMoreRow";
import { getBrowsePage, type BrowsePage } from "../lib/api/titles";
import { getString } from "../lib/i18n/index";
import { browseParams, browseRequest, browseStateFrom, type BrowseState } from "../lib/titles/browseFilters";
import { sortTitles } from "../lib/titles/searchFilters";
import { usePagedTitles } from "../lib/titles/usePagedTitles";
import { useTitleGenres } from "../lib/titles/useTitleGenres";
import { useTitlesStore } from "../store/useTitlesStore";

/** The full list behind a Movies & TV row's See all, page by page. */
export default function TitlesBrowse() {
  const key = useParams().key ?? "";
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const state = useMemo(() => browseStateFrom(new URLSearchParams(query)), [query]);
  const setState = (next: BrowseState) => setParams(browseParams(next), { replace: true });
  const request = browseRequest(state);
  const list = usePagedTitles<BrowsePage>(key ? `${key}?${query}` : null, (page) => getBrowsePage(key, page, request));
  const genres = useTitleGenres();
  const filtering = list.last?.filtering ?? "discover";
  // TMDB sorts lists it discovers; the others are sorted as they load.
  const items = useMemo(
    () => (filtering === "loaded" && state.sort && state.sort !== "popularity" ? sortTitles(list.items, state.sort) : list.items),
    [filtering, state.sort, list.items],
  );
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const title = rowTitle(key, list.last?.label ?? null);

  return (
    <div className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 pb-20">
        <header className="border-b border-outline-soft pb-5">
          <h1 dir="auto" className="min-h-10 text-3xl font-bold tracking-tight text-chrome-neutral-100 lg:text-4xl">
            {title ?? (list.last ? getString("titles_nav") : "")}
          </h1>
        </header>
        <BrowseFilterBar state={state} onChange={setState} filtering={filtering} kinds={list.last?.kinds ?? ["movie", "tv"]} genres={genres} />
        {items.length > 0 || (list.last && list.hasMore) ? (
          <>
            <TitleGrid items={items} savedIds={savedIds} idOf={posterId} />
            <LoadMoreRow
              hasMore={list.hasMore}
              loading={list.loading}
              failed={list.error !== null}
              onLoadMore={list.loadMore}
              loadingText={getString("loading")}
              failedText={getString("titles_error_generic_title")}
            />
          </>
        ) : list.error ? (
          <TitlesError error={list.error} onRetry={list.retry} />
        ) : list.loading || !list.last ? (
          <TitlesLoading rows={2} />
        ) : (
          <EmptyState icon={SearchX} title={getString("titles_browse_empty")} />
        )}
        <TmdbAttribution />
      </div>
    </div>
  );
}
