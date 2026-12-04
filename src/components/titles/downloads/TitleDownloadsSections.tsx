import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FolderOpen, Info, MoreVertical, Trash2 } from "lucide-react";

import type { SavedTitle } from "../../../lib/api/titleDownloads";
import { alignToEnd, joinIsolated } from "../../../lib/direction";
import { formatBytes } from "../../../lib/downloadOptions";
import { getPlural, getString } from "../../../lib/i18n/index";
import { titlePath } from "../../../lib/titles/paths";
import { savedEpisode, savedPlayRequest, savedSeasons } from "../../../lib/titles/savedTitles";
import { useTitleDownloadActions } from "../../../lib/titles/useTitleDownloadState";
import { useGridStyle } from "../../../lib/useGridColumns";
import { useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";
import { titleKey, useTitlesStore, watchedIds } from "../../../store/useTitlesStore";
import { useTitleWatchStore } from "../../../store/useTitleWatchStore";
import { SelectableRow } from "../../common/SelectableRow";
import type { MenuAnchor } from "../../ui/AnchoredPortalMenu";
import { MediaMenu, type MediaMenuAction } from "../../ui/MediaMenu";
import { EpisodeList } from "../EpisodeList";
import { TitlePoster, TitlePosterCard } from "../TitlePosterCard";
import { downloadMenuActions } from "./downloadMenu";
import { usePoster } from "../../../lib/titles/posters";

export interface ShowGroup {
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  episodes: number;
  bytes: number;
  saved: SavedTitle[];
}

function matches(query: string, title: SavedTitle): boolean {
  if (!query) return true;
  return `${title.title} ${title.episodeName ?? ""}`.toLowerCase().includes(query);
}

/** Saved movies and shows, for the Downloads page; shows are one group each with their episodes. */
export function useSavedTitleGroups(query: string): { movies: SavedTitle[]; shows: ShowGroup[] } {
  const saved = useTitleDownloadsStore((s) => s.saved);
  return useMemo(() => {
    const found = saved.filter((title) => matches(query, title));
    const shows = new Map<number, ShowGroup>();
    for (const title of found.filter((t) => t.kind === "episode")) {
      const group = shows.get(title.tmdbId) ?? { tmdb: title.tmdbId, title: title.title, year: title.year, poster: title.posterUrl, episodes: 0, bytes: 0, saved: [] };
      group.episodes += 1;
      group.bytes += title.sizeBytes;
      group.poster ??= title.posterUrl;
      group.saved.push(title);
      shows.set(title.tmdbId, group);
    }
    return { movies: found.filter((t) => t.kind === "movie"), shows: [...shows.values()] };
  }, [saved, query]);
}

function SectionTitle({ children, total }: { children: string; total: string | null }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-2 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
      {children}
      {total ? <span className="font-normal normal-case tracking-normal tabular-nums">{total}</span> : null}
    </h2>
  );
}

/** Saved titles picked on the Downloads page while it is selecting. */
export interface TitleSelection {
  selected: ReadonlySet<string>;
  toggle: (mediaIds: string[]) => void;
}

const seasonLabel = (season: number) => (season === 0 ? getString("titles_specials") : getString("titles_season_number", season));

const MENU_BUTTON =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** A show's saved episodes, by season, each playable and deletable, under a header for the whole show. */
function SavedShow({ show, selection }: { show: ShowGroup; selection: TitleSelection | null }) {
  const navigate = useNavigate();
  const watch = useTitleWatchStore((s) => s.watch);
  const actions = useTitleDownloadActions();
  const rows = useTitlesStore((s) => s.progress[titleKey("tv", show.tmdb)]);
  const setWatched = useTitlesStore((s) => s.setWatched);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const poster = usePoster("tv", show.tmdb, show.poster);
  useEffect(() => {
    void useTitlesStore.getState().loadProgress("tv", show.tmdb).catch(() => undefined);
  }, [show.tmdb]);
  const watched = useMemo(() => watchedIds(rows), [rows]);
  const progress = useMemo(
    () => new Map((rows ?? []).filter((row) => !row.watched && row.durationMs > 0).map((row) => [row.mediaId, (row.positionMs / row.durationMs) * 100])),
    [rows],
  );
  const byId = useMemo(() => new Map(show.saved.map((title) => [title.mediaId, title])), [show.saved]);
  const ids = show.saved.map((title) => title.mediaId);
  const allSelected = selection !== null && ids.every((id) => selection.selected.has(id));
  const showActions: MediaMenuAction[] = [
    { id: "open", label: getString("titles_go_to_show"), icon: <Info size={18} />, onSelect: () => navigate(titlePath("tv", show.tmdb)) },
    { id: "reveal", label: getString("titles_download_reveal"), icon: <FolderOpen size={18} />, onSelect: () => actions.reveal(ids[0]!) },
    { id: "delete", label: getString("titles_download_delete_show"), icon: <Trash2 size={18} />, danger: true, onSelect: () => actions.remove(ids) },
  ];
  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setAnchor((open) => (open ? null : { top: rect.bottom + 4, ...alignToEnd(rect) }));
  };
  const header = (
    <div className="flex items-center gap-4">
      <div className="w-12 shrink-0">
        <TitlePoster src={poster} alt="" className="rounded-lg" />
      </div>
      <div className="min-w-0 flex-1">
        <Link to={titlePath("tv", show.tmdb)} dir="auto" className="line-clamp-1 font-semibold text-chrome-neutral-100 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {show.title}
        </Link>
        <p className="text-xs tabular-nums text-chrome-neutral-400">{joinIsolated([getPlural("titles_episodes_count", show.episodes), formatBytes(show.bytes)])}</p>
      </div>
      {selection ? null : (
        <button type="button" aria-label={getString("titles_show_options")} aria-haspopup="menu" aria-expanded={anchor !== null} onClick={openMenu} className={MENU_BUTTON}>
          <MoreVertical className="h-5 w-5" />
        </button>
      )}
    </div>
  );
  return (
    <div data-title-download={`title:t${show.tmdb}`} className="flex scroll-mt-24 flex-col gap-3">
      {selection ? (
        <SelectableRow selecting selected={allSelected} onToggle={() => selection.toggle(allSelected ? ids : ids.filter((id) => !selection.selected.has(id)))}>
          <div className="py-1 pe-10">{header}</div>
        </SelectableRow>
      ) : (
        header
      )}
      {savedSeasons(show.saved).map(({ season, episodes }) => (
        <div key={season} className="flex flex-col gap-2">
          {show.saved.some((title) => (title.season ?? 0) !== season) ? <h3 className="text-sm font-medium text-chrome-neutral-400">{seasonLabel(season)}</h3> : null}
          <EpisodeList
            episodes={episodes.map((title) => (title.available ? savedEpisode(title) : { ...savedEpisode(title), overview: getString("titles_download_missing") }))}
            watched={watched}
            progress={progress}
            onToggle={(episode) => void setWatched("tv", show.tmdb, [episode.id], !watched.has(episode.id))}
            onPlay={(episode) => {
              const title = byId.get(episode.id);
              if (title) watch(savedPlayRequest(title));
            }}
            menuActions={(episode) => downloadMenuActions(byId.get(episode.id) ?? null, null, actions)}
            stillPlays
            selection={selection ? { selected: selection.selected, onToggle: (episode) => selection.toggle([episode.id]) } : null}
          />
        </div>
      ))}
      {anchor ? (
        <MediaMenu anchor={anchor} onClose={() => setAnchor(null)} header={{ title: show.title, image: poster, imageShape: "portrait" }} actions={showActions} />
      ) : null}
    </div>
  );
}

/** The Movies & TV part of the Downloads page. */
export function TitleDownloadsSections({ movies, shows, selection = null }: { movies: SavedTitle[]; shows: ShowGroup[]; selection?: TitleSelection | null }) {
  const watch = useTitleWatchStore((s) => s.watch);
  const gridStyle = useGridStyle({ density: "dense" });
  const movieBytes = movies.reduce((sum, movie) => sum + movie.sizeBytes, 0);
  const showBytes = shows.reduce((sum, show) => sum + show.bytes, 0);
  return (
    <>
      {movies.length > 0 ? (
        <section className="min-w-0">
          <SectionTitle total={joinIsolated([getPlural("titles_downloads_movies_count", movies.length), formatBytes(movieBytes)])}>
            {getString("titles_section_movies")}
          </SectionTitle>
          <div className="flow-grid gap-y-8" style={gridStyle}>
            {movies.map((movie) => (
              <div key={movie.mediaId} data-title-download={movie.mediaId} className="min-w-0 scroll-mt-24">
                <SelectableRow card selecting={selection !== null} selected={selection?.selected.has(movie.mediaId) ?? false} onToggle={selection ? () => selection.toggle([movie.mediaId]) : undefined}>
                  <TitlePosterCard
                    item={{ kind: "movie", tmdb: movie.tmdbId, title: movie.title, year: movie.year, poster: movie.posterUrl, badge: movie.height ? getString("titles_quality_height", movie.height) : null }}
                    caption={joinIsolated([movie.year ? String(movie.year) : null, formatBytes(movie.sizeBytes), movie.available ? null : getString("titles_download_missing")])}
                    onOpen={() => watch(savedPlayRequest(movie))}
                  />
                </SelectableRow>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {shows.length > 0 ? (
        <section className="min-w-0">
          <SectionTitle total={joinIsolated([getPlural("titles_episodes_count", shows.reduce((n, s) => n + s.episodes, 0)), formatBytes(showBytes)])}>
            {getString("titles_section_shows")}
          </SectionTitle>
          <div className="flex flex-col gap-8">
            {shows.map((show) => (
              <SavedShow key={show.tmdb} show={show} selection={selection} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
