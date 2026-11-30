import { useEffect, useMemo, useState } from "react";
import { SearchX } from "lucide-react";

import { TitleGrid } from "../components/titles/TitleGrid";
import { AnimeRows } from "../components/titles/AnimeRows";
import { BrowseSection, ForYouSection } from "../components/titles/BrowseSection";
import { SourceRows } from "../components/titles/SourceRows";
import { TitleShelf } from "../components/titles/TitleShelf";
import { TitlesError, TitlesLoading, TmdbAttribution, WatchlistEmpty } from "../components/titles/TitleStates";
import { posterId } from "../components/titles/TitlePosterCard";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadMoreRow } from "../components/ui/LoadMoreRow";
import { SearchInput } from "../components/ui/SearchInput";
import { getString, type StringKey } from "../lib/i18n/index";
import { useTitleSearch } from "../lib/titles/useTitleSearch";
import { SETTINGS } from "../lib/settings/schema";
import { useForYouRows } from "../lib/titles/useTitles";
import { useBoolPref } from "../lib/usePreference";
import { useMediaSourcesStore } from "../store/useMediaSourcesStore";
import { useTitlesStore } from "../store/useTitlesStore";


type SectionId = "for-you" | "new" | "anime" | "movies" | "shows" | "world" | "streaming" | "sources";

const SECTION_TITLES: Record<SectionId, StringKey> = {
  "for-you": "titles_section_for_you",
  new: "titles_section_new",
  anime: "titles_anime",
  movies: "titles_section_movies",
  shows: "titles_section_shows",
  world: "titles_section_world",
  streaming: "titles_section_streaming",
  sources: "titles_section_sources",
};

function jumpTo(id: SectionId) {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(`titles-${id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Chips that scroll to each section of the page. */
function JumpBar({ sections }: { sections: SectionId[] }) {
  return (
    <nav aria-label={getString("titles_jump_to")} className="hide-scrollbar -mx-3 -mt-2 flex gap-2 overflow-x-auto px-3 pb-1">
      {sections.map((id) => (
        <Chip key={id} onClick={() => jumpTo(id)}>
          {getString(SECTION_TITLES[id])}
        </Chip>
      ))}
    </nav>
  );
}

function BrowseSections({ savedIds }: { savedIds: ReadonlySet<string> }) {
  const forYou = useForYouRows();
  const [anilist] = useBoolPref(SETTINGS.TITLES_ANILIST, true);
  const anyProvider = useMediaSourcesStore((s) => s.extensions.some((e) => e.kind === "provider" && e.enabled));
  const hasForYou = (forYou.data?.length ?? 0) > 0;
  const sections: SectionId[] = [
    ...(hasForYou ? (["for-you"] as const) : []),
    "new",
    ...(anilist ? (["anime"] as const) : []),
    "movies",
    "shows",
    "world",
    "streaming",
    ...(anyProvider ? (["sources"] as const) : []),
  ];
  const section = (id: SectionId) => ({ id: `titles-${id}`, title: getString(SECTION_TITLES[id]), savedIds, idOf: posterId });
  return (
    <>
      <JumpBar sections={sections} />
      {hasForYou && forYou.data ? <ForYouSection id="titles-for-you" rows={forYou.data} savedIds={savedIds} idOf={posterId} /> : null}
      <BrowseSection {...section("new")} group="highlights" eager />
      <AnimeRows id="titles-anime" savedIds={savedIds} idOf={posterId} />
      <BrowseSection {...section("movies")} group="movies" />
      <BrowseSection {...section("shows")} group="shows" />
      <BrowseSection {...section("world")} group="world" />
      <BrowseSection {...section("streaming")} group="streaming" credit={getString("titles_streaming_attribution")} />
      <SourceRows id="titles-sources" savedIds={savedIds} idOf={posterId} />
    </>
  );
}

function SearchResults({ typed, savedIds }: { typed: string; savedIds: ReadonlySet<string> }) {
  const search = useTitleSearch(typed);
  if (!search.query) return <TitlesLoading rows={1} />;
  if (search.error && search.items.length === 0) return <TitlesError error={search.error} onRetry={search.retry} />;
  if (search.items.length === 0) {
    return search.loading ? (
      <TitlesLoading rows={1} />
    ) : (
      <EmptyState icon={SearchX} title={getString("titles_search_empty_title")} body={getString("titles_search_empty_body")} />
    );
  }
  return (
    <>
      <TitleGrid items={search.items} savedIds={savedIds} idOf={posterId} />
      <LoadMoreRow
        hasMore={search.hasMore}
        loading={search.loading}
        failed={search.error !== null}
        onLoadMore={search.loadMore}
        loadingText={getString("loading")}
        failedText={getString("titles_error_generic_title")}
      />
    </>
  );
}

export default function Titles() {
  const [typed, setTyped] = useState("");
  const library = useTitlesStore((s) => s.library);
  const libraryLoaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);

  const loadSources = useMediaSourcesStore((s) => s.load);

  useEffect(() => {
    void loadLibrary();
    void loadSources().catch(() => undefined);
  }, [loadLibrary, loadSources]);

  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const searching = typed.trim().length > 0;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 pb-20">
        <header className="flex flex-col gap-4 border-b border-outline-soft pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100 lg:text-4xl">{getString("titles_nav")}</h1>
            <p className="mt-2 text-sm text-chrome-neutral-400">{getString("titles_subtitle")}</p>
          </div>
          <SearchInput
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={getString("titles_search_hint")}
            aria-label={getString("titles_search_hint")}
            pill
            containerClassName="w-full lg:w-96"
          />
        </header>

        {searching ? (
          <SearchResults typed={typed} savedIds={savedIds} />
        ) : (
          <>
            {libraryLoaded && library.length === 0 ? (
              <WatchlistEmpty />
            ) : (
              <TitleShelf title={getString("titles_watchlist")} items={library} savedIds={savedIds} idOf={posterId} />
            )}
            <BrowseSections savedIds={savedIds} />
          </>
        )}

        <TmdbAttribution />
      </div>
    </div>
  );
}
