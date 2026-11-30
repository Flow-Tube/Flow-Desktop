import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { SearchX } from "lucide-react";

import { rowTitle } from "../components/titles/rowTitles";
import { TitleGrid } from "../components/titles/TitleGrid";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../components/titles/TitleStates";
import { posterId } from "../components/titles/TitlePosterCard";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadMoreRow } from "../components/ui/LoadMoreRow";
import { getBrowsePage, type BrowsePage } from "../lib/api/titles";
import { getString } from "../lib/i18n/index";
import { usePagedTitles } from "../lib/titles/usePagedTitles";
import { useTitlesStore } from "../store/useTitlesStore";


/** The full list behind a Movies & TV row's See all, page by page. */
export default function TitlesBrowse() {
  const key = useParams().key ?? "";
  const list = usePagedTitles<BrowsePage>(key || null, (page) => getBrowsePage(key, page));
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
        {list.items.length > 0 ? (
          <>
            <TitleGrid items={list.items} savedIds={savedIds} idOf={posterId} />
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
