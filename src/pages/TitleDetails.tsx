import { useEffect, useMemo } from "react";
import { Navigate, useParams } from "react-router-dom";

import { ShowSeasons } from "../components/titles/ShowSeasons";
import { posterId } from "../components/titles/TitlePosterCard";
import { TitleShelf } from "../components/titles/TitleShelf";
import { TitleHero } from "../components/titles/TitleHero";
import { PlayMovieButton, WatchedButton, WatchlistButton } from "../components/titles/TitleActions";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../components/titles/TitleStates";
import type { MovieDetails, ShowDetails, TitleSummary } from "../lib/api/titles";
import { getPlural, getString } from "../lib/i18n/index";
import { formatAirDate } from "../lib/titles/format";
import { useMovie, useShow } from "../lib/titles/useTitles";
import { titleKey, useTitlesStore, watchedIds } from "../store/useTitlesStore";

function rating(value: number | null): string | null {
  return value ? getString("titles_rating", value.toFixed(1)) : null;
}


function MoreLikeThis({ items }: { items: TitleSummary[] }) {
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);
  if (items.length === 0) return null;
  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8">
      <TitleShelf title={getString("titles_more_like_this")} items={items} savedIds={savedIds} idOf={posterId} />
    </div>
  );
}

function nextEpisodeNote(next: ShowDetails["nextEpisode"]): string | null {
  if (!next) return null;
  const date = formatAirDate(next.airDate);
  return date
    ? getString("titles_next_episode", next.season, next.episode, date)
    : getString("titles_next_episode_undated", next.season, next.episode);
}

function MoviePage({ movie }: { movie: MovieDetails }) {
  const rows = useTitlesStore((s) => s.progress[titleKey("movie", movie.tmdb)]);
  const setWatched = useTitlesStore((s) => s.setWatched);
  const watched = watchedIds(rows).has(movie.id);
  return (
    <>
    <TitleHero
      title={movie.title}
      originalTitle={movie.originalTitle}
      tagline={movie.tagline}
      overview={movie.overview}
      poster={movie.poster}
      backdrop={movie.backdrop}
      genres={movie.genres}
      cast={movie.cast.slice(0, 8).map((person) => person.name)}
      meta={[
        movie.year ? String(movie.year) : null,
        movie.certification,
        movie.runtimeMin ? getString("titles_runtime_minutes", movie.runtimeMin) : null,
        rating(movie.rating),
      ]}
      actions={
        <>
          <PlayMovieButton movie={movie} />
          <WatchlistButton title={movie} />
          <WatchedButton watched={watched} onToggle={() => void setWatched("movie", movie.tmdb, [movie.id], !watched)} />
        </>
      }
    />
    <MoreLikeThis items={movie.recommendations} />
    </>
  );
}

function ShowPage({ show }: { show: ShowDetails }) {
  const regularSeasons = show.seasons.filter((season) => season.number > 0).length;
  return (
    <>
      <TitleHero
        title={show.title}
        originalTitle={show.originalTitle}
        tagline={show.tagline}
        overview={show.overview}
        poster={show.poster}
        backdrop={show.backdrop}
        genres={show.genres}
        cast={show.cast.slice(0, 8).map((person) => person.name)}
        note={nextEpisodeNote(show.nextEpisode)}
        meta={[
          show.year ? String(show.year) : null,
          show.certification,
          regularSeasons > 0 ? getPlural("titles_seasons_count", regularSeasons) : null,
          show.episodeCount ? getPlural("titles_episodes_count", show.episodeCount) : null,
          rating(show.rating),
        ]}
        actions={<WatchlistButton title={show} />}
      />
      <div className="mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8">
        <ShowSeasons show={show} />
      </div>
      <MoreLikeThis items={show.recommendations} />
    </>
  );
}

function useTmdbParam(): { kind: "movie" | "tv" | null; tmdb: number | null } {
  const params = useParams();
  const kind = params.kind === "movie" || params.kind === "tv" ? params.kind : null;
  const tmdb = Number(params.tmdb);
  return { kind, tmdb: Number.isSafeInteger(tmdb) && tmdb > 0 ? tmdb : null };
}

export default function TitleDetails() {
  const { kind, tmdb } = useTmdbParam();
  const movie = useMovie(kind === "movie" ? tmdb : null);
  const show = useShow(kind === "tv" ? tmdb : null);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const libraryLoaded = useTitlesStore((s) => s.libraryLoaded);
  const loadProgress = useTitlesStore((s) => s.loadProgress);

  useEffect(() => {
    if (!libraryLoaded) void loadLibrary();
  }, [libraryLoaded, loadLibrary]);
  useEffect(() => {
    if (kind && tmdb) void loadProgress(kind, tmdb);
  }, [kind, tmdb, loadProgress]);

  if (!kind || !tmdb) return <Navigate to="/titles" replace />;
  const query = kind === "movie" ? movie : show;

  return (
    // Keyed on the title, so following "More like this" starts the new page at the top.
    <div key={`${kind}:${tmdb}`} className="flex-1 overflow-y-auto">
      <div className="flex flex-col gap-8 pb-20">
        {query.error && !query.data ? (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
            <TitlesError error={query.error} onRetry={query.reload} />
          </div>
        ) : movie.data ? (
          <MoviePage movie={movie.data} />
        ) : show.data ? (
          <ShowPage show={show.data} />
        ) : (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
            <TitlesLoading rows={1} />
          </div>
        )}
        <div className="mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8">
          <TmdbAttribution />
        </div>
      </div>
    </div>
  );
}
