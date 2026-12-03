import { useMemo, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { SearchX } from "lucide-react";

import { BrowseFilterBar } from "./BrowseFilterBar";
import { TitleGrid } from "../TitleGrid";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../TitleStates";
import { posterId } from "../TitlePosterCard";
import { EmptyState } from "../../ui/EmptyState";
import { LoadMoreRow } from "../../ui/LoadMoreRow";
import { getBrowsePage, type BrowsePage } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { browseParams, browseRequest, browseStateFrom, type BrowseState } from "../../../lib/titles/browseFilters";
import { sortTitles } from "../../../lib/titles/searchFilters";
import { usePagedTitles } from "../../../lib/titles/usePagedTitles";
import { useTitleGenres } from "../../../lib/titles/useTitleGenres";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { useHideWatchedRows } from "../../../lib/titles/hiddenTitles";

interface BrowseViewProps {
  browseKey: string;
  /** What goes above the filters, given the list's name once it is known. */
  header: (label: string | null, loaded: boolean) => ReactNode;
}

/** A Movies & TV list page by page, with its filters: a row's See all, a studio's titles. */
export function BrowseView({ browseKey: key, header }: BrowseViewProps) {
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
  const hideWatched = useHideWatchedRows();
  const shown = useMemo(() => hideWatched.filter(items), [hideWatched, items]);
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);

  return (
    <div className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 pb-20">
        {header(list.last?.label ?? null, list.last !== null)}
        <BrowseFilterBar
          state={state}
          onChange={setState}
          filtering={filtering}
          kinds={list.last?.kinds ?? ["movie", "tv"]}
          genres={genres}
          hideWatched={{ on: hideWatched.on, onChange: hideWatched.setOn }}
        />
        {shown.length > 0 || (list.last && list.hasMore) ? (
          <>
            <TitleGrid items={shown} savedIds={savedIds} idOf={posterId} />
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
