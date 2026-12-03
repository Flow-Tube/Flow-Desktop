import { useEffect, useMemo } from "react";

import { AnimeRows } from "../components/titles/AnimeRows";
import { BrandsShelf } from "../components/titles/BrandsShelf";
import { ContinueWatchingShelf } from "../components/titles/ContinueWatchingShelf";
import { TitlesHero } from "../components/titles/hero/TitlesHero";
import { BrowseSection, ForYouSection } from "../components/titles/BrowseSection";
import { SourceRows } from "../components/titles/SourceRows";
import { TitlesError, TmdbAttribution } from "../components/titles/TitleStates";
import { BackendApiError } from "../lib/api/errors";
import { useTitlesKeyStatus } from "../lib/titles/useTitlesKeyStatus";
import { posterId } from "../components/titles/TitlePosterCard";
import { Chip } from "../components/ui/Chip";
import { getString, type StringKey } from "../lib/i18n/index";
import { SETTINGS } from "../lib/settings/schema";
import { useForYouRows } from "../lib/titles/useTitles";
import { useBoolPref, usePreference } from "../lib/usePreference";
import { useMediaSourcesStore } from "../store/useMediaSourcesStore";
import { useTitlesStore } from "../store/useTitlesStore";
import { useHideWatchedRows } from "../lib/titles/hiddenTitles";
import { HideWatchedChip } from "../components/titles/HideWatchedChip";


const KEY_MISSING = new BackendApiError("No TMDB key", "titlesKeyMissing", null);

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
  const hideWatched = useHideWatchedRows();
  return (
    <div className="-mx-3 -mt-2 flex items-center gap-2 px-3 pb-1">
      <nav aria-label={getString("titles_jump_to")} className="hide-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
        {sections.map((id) => (
          <Chip key={id} onClick={() => jumpTo(id)}>
            {getString(SECTION_TITLES[id])}
          </Chip>
        ))}
      </nav>
      <HideWatchedChip on={hideWatched.on} onChange={hideWatched.setOn} />
    </div>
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
      <BrandsShelf />
      <AnimeRows id="titles-anime" savedIds={savedIds} idOf={posterId} />
      <BrowseSection {...section("movies")} group="movies" />
      <BrowseSection {...section("shows")} group="shows" />
      <BrowseSection {...section("world")} group="world" />
      <BrowseSection {...section("streaming")} group="streaming" credit={getString("titles_streaming_attribution")} />
      <SourceRows id="titles-sources" savedIds={savedIds} idOf={posterId} />
    </>
  );
}

export default function Titles() {
  const library = useTitlesStore((s) => s.library);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const loadSources = useMediaSourcesStore((s) => s.load);

  useEffect(() => {
    void loadLibrary();
    void loadSources().catch(() => undefined);
  }, [loadLibrary, loadSources]);

  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  const [userKey] = usePreference(SETTINGS.TITLES_TMDB_TOKEN, "");
  const hasKey = useTitlesKeyStatus(userKey);

  // Every row, the hero and the source and AniList rows (matched to TMDB) need a key: one notice
  // says so instead of a page of empty sections.
  if (hasKey === false) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-[1600px]">
          <TitlesError error={KEY_MISSING} onRetry={() => window.location.reload()} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <TitlesHero />
      {/* The first rows start inside the hero's fade, so the two read as one surface. */}
      <div className="relative z-10 mx-auto -mt-[18vh] flex w-full max-w-[1600px] flex-col gap-8 px-4 pb-20 sm:px-6 lg:px-8">
        <ContinueWatchingShelf />
        <BrowseSections savedIds={savedIds} />
        <TmdbAttribution />
      </div>
    </div>
  );
}
