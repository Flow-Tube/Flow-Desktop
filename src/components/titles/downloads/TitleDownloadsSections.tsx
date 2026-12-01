import { useMemo } from "react";

import type { SavedTitle } from "../../../lib/api/titleDownloads";
import { joinIsolated } from "../../../lib/direction";
import { formatBytes } from "../../../lib/downloadOptions";
import { getPlural, getString } from "../../../lib/i18n/index";
import { useGridStyle } from "../../../lib/useGridColumns";
import { useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";
import { TitlePosterCard } from "../TitlePosterCard";

export interface ShowGroup {
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  episodes: number;
  bytes: number;
}

function matches(query: string, title: SavedTitle): boolean {
  if (!query) return true;
  return `${title.title} ${title.episodeName ?? ""}`.toLowerCase().includes(query);
}

/** Saved movies and shows, for the Downloads page; shows are one card each with their episode count. */
export function useSavedTitleGroups(query: string): { movies: SavedTitle[]; shows: ShowGroup[] } {
  const saved = useTitleDownloadsStore((s) => s.saved);
  return useMemo(() => {
    const found = saved.filter((title) => matches(query, title));
    const shows = new Map<number, ShowGroup>();
    for (const title of found.filter((t) => t.kind === "episode")) {
      const group = shows.get(title.tmdbId) ?? { tmdb: title.tmdbId, title: title.title, year: title.year, poster: title.posterUrl, episodes: 0, bytes: 0 };
      group.episodes += 1;
      group.bytes += title.sizeBytes;
      group.poster ??= title.posterUrl;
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

/** The Movies & TV part of the Downloads page. Posters open the title's page, which plays the saved copy. */
export function TitleDownloadsSections({ movies, shows }: { movies: SavedTitle[]; shows: ShowGroup[] }) {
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
              <TitlePosterCard
                key={movie.mediaId}
                item={{ kind: "movie", tmdb: movie.tmdbId, title: movie.title, year: movie.year, poster: movie.posterUrl, badge: movie.height ? getString("titles_quality_height", movie.height) : null }}
                caption={joinIsolated([movie.year ? String(movie.year) : null, formatBytes(movie.sizeBytes), movie.available ? null : getString("titles_download_missing")])}
              />
            ))}
          </div>
        </section>
      ) : null}
      {shows.length > 0 ? (
        <section className="min-w-0">
          <SectionTitle total={joinIsolated([getPlural("titles_episodes_count", shows.reduce((n, s) => n + s.episodes, 0)), formatBytes(showBytes)])}>
            {getString("titles_section_shows")}
          </SectionTitle>
          <div className="flow-grid gap-y-8" style={gridStyle}>
            {shows.map((show) => (
              <TitlePosterCard
                key={show.tmdb}
                item={{ kind: "tv", tmdb: show.tmdb, title: show.title, year: show.year, poster: show.poster, badge: getPlural("titles_episodes_count", show.episodes) }}
                caption={joinIsolated([show.year ? String(show.year) : null, formatBytes(show.bytes)])}
              />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
