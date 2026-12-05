import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { Clapperboard, Play, ShieldAlert } from "lucide-react";

import { ShowSeasons } from "../components/titles/ShowSeasons";
import { posterId } from "../components/titles/TitlePosterCard";
import { TitleShelf } from "../components/titles/TitleShelf";
import { PlayFileButton } from "../components/titles/PlayFileButton";
import { WatchedButton } from "../components/titles/TitleActions";
import { LogWatchDialog } from "../components/titles/tracker/LogWatchDialog";
import { TitleTrackRow } from "../components/titles/tracker/TitleTrackRow";
import { ListsButton } from "../components/titles/lists/ListsButton";
import { RemindButton } from "../components/titles/tracker/RemindButton";
import { TrackStatusButton } from "../components/titles/tracker/TrackStatusButton";
import { TitleDownloadButton } from "../components/titles/downloads/TitleDownloadButton";
import { TitlesError, TitlesLoading, TmdbAttribution } from "../components/titles/TitleStates";
import { CastShelf } from "../components/titles/details/CastShelf";
import { EpisodeRatings } from "../components/titles/details/EpisodeRatings";
import { CharactersShelf } from "../components/titles/details/CharactersShelf";
import { CollectionRow } from "../components/titles/details/CollectionRow";
import { DetailsHero } from "../components/titles/details/DetailsHero";
import { KeywordChips } from "../components/titles/details/KeywordChips";
import { ExternalLinkButtons, type ExternalLinkItem } from "../components/titles/ExternalLinkButtons";
import { SectionNav, type DetailsSection } from "../components/titles/details/SectionNav";
import { WatchOrder } from "../components/titles/details/WatchOrder";
import { WhereToWatch } from "../components/titles/details/WhereToWatch";
import { Button } from "../components/ui/Button";
import { DetailRows } from "../components/ui/DetailRows";
import { EmptyState } from "../components/ui/EmptyState";
import type { AnimeDetails, MovieDetails, ShowDetails, TitleSummary } from "../lib/api/titles";
import { joinIsolated } from "../lib/direction";
import { getPlural, getString } from "../lib/i18n/index";
import { formatAirDate } from "../lib/titles/format";
import { titleFacts } from "../lib/titles/titleFacts";
import { moviePlay, showPlay } from "../lib/titles/titlePlay";
import { movieTarget } from "../lib/titles/titleDownloadRequest";
import { resumeAtSec } from "../lib/titles/resume";
import { useStreamPrefetch } from "../lib/titles/useStreamPrefetch";
import { useOpenTrailer } from "../lib/titles/useOpenTrailer";
import { useAnimeDetails, useMovie, useShow } from "../lib/titles/useTitles";
import { titleKey, useTitlesStore, watchedIds } from "../store/useTitlesStore";
import { useTitleWatchStore } from "../store/useTitleWatchStore";
import { useTitleDownloadDialogStore } from "../store/useTitleDownloadDialogStore";
import { useMatchedFiles } from "../lib/titles/useMatchedFiles";
import { creditScenes, creditScenesFact } from "../lib/titles/creditScenes";
import { changePosterAction } from "../lib/titles/posters";

type Details = MovieDetails | ShowDetails;

const SECTION = "mx-auto w-full max-w-[1600px] scroll-mt-28 px-4 sm:px-6 lg:px-8";

function useSavedIds(): ReadonlySet<string> {
  const library = useTitlesStore((s) => s.library);
  return useMemo(() => new Set(library.map(posterId)), [library]);
}

function PlayButton({ play }: { play: ReturnType<typeof moviePlay> | null }) {
  const watch = useTitleWatchStore((s) => s.watch);
  if (!play) return null;
  return (
    <Button type="button" onClick={() => watch(play.request)} className="focus-visible:ring-2 focus-visible:ring-primary">
      <Play size={16} fill="currentColor" />
      {play.label}
    </Button>
  );
}

function TrailerButton({ title }: { title: Details }) {
  const openTrailer = useOpenTrailer();
  if (!title.trailer) return null;
  const trailer = title.trailer;
  return (
    <Button type="button" variant="tonal" onClick={() => openTrailer(trailer, title.title)} className="focus-visible:ring-2 focus-visible:ring-primary">
      <Clapperboard size={16} />
      {getString("titles_trailer")}
    </Button>
  );
}

/** The creators or director and where it airs, under the overview. */
function credits(title: Details): string | null {
  const job = title.kind === "tv" ? "Creator" : "Director";
  const people = [...new Set(title.crew.filter((c) => c.job === job).map((c) => c.name))].slice(0, 2).join(", ");
  const where = title.kind === "tv" ? (title as ShowDetails).networks[0]?.name : null;
  return joinIsolated([people || null, where]) || null;
}

function nextEpisodeNote(next: ShowDetails["nextEpisode"]): string | null {
  if (!next) return null;
  const date = formatAirDate(next.airDate);
  return date
    ? getString("titles_next_episode", next.season, next.episode, date)
    : getString("titles_next_episode_undated", next.season, next.episode);
}

function ExternalLinks({ title, anime }: { title: Details; anime: AnimeDetails | null }) {
  const links = [
    title.imdb ? { label: getString("titles_open_imdb"), url: `https://www.imdb.com/title/${title.imdb}/` } : null,
    { label: getString("titles_open_tmdb"), url: `https://www.themoviedb.org/${title.kind}/${title.tmdb}` },
    anime?.url ? { label: getString("titles_open_anilist"), url: anime.url } : null,
  ].filter((link): link is ExternalLinkItem => link !== null);
  return <ExternalLinkButtons links={links} />;
}

/** Facts, keywords and links. */
function DetailsSectionView({ id, title, anime }: { id: string; title: Details; anime: AnimeDetails | null }) {
  const facts = titleFacts(title, anime);
  return (
    <section id={id} className={`${SECTION} flex flex-col gap-4`}>
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_section_details")}</h2>
      <div className="grid grid-cols-12 gap-4">
        <div className="surface-panel col-span-12 grid gap-x-8 gap-y-3 rounded-2xl p-5 sm:grid-cols-2 lg:col-span-7">
          <DetailRows rows={facts.slice(0, Math.ceil(facts.length / 2))} />
          <DetailRows rows={facts.slice(Math.ceil(facts.length / 2))} />
        </div>
        <div className="col-span-12 flex flex-col gap-6 lg:col-span-5">
          <WhereToWatch watch={title.watch} />
          <KeywordChips keywords={title.keywords} />
          <ExternalLinks title={title} anime={anime} />
        </div>
      </div>
    </section>
  );
}

const IN_ORDER = new Set(["PREQUEL", "SEQUEL", "SIDE_STORY"]);

function Rows({ title, anime, savedIds }: { title: Details; anime: AnimeDetails | null; savedIds: ReadonlySet<string> }) {
  // Prequels, sequels and side stories are in the watch order; the rest stay a row of their own.
  const related: TitleSummary[] = anime?.related.filter((r) => !IN_ORDER.has(r.relation)).map((r) => r.title) ?? [];
  return (
    <>
      {anime ? (
        <div className={SECTION}>
          <WatchOrder id="title-order" anilist={anime.anilist} pageId={title.id} />
        </div>
      ) : null}
      {related.length > 0 ? (
        <div className={SECTION}>
          <TitleShelf title={getString("titles_related_anime")} items={related} savedIds={savedIds} idOf={posterId} />
        </div>
      ) : null}
      {title.kind === "movie" && (title as MovieDetails).collection ? (
        <div className={SECTION}>
          <CollectionRow id="title-collection" collection={(title as MovieDetails).collection!} savedIds={savedIds} />
        </div>
      ) : null}
      {title.recommendations.length > 0 ? (
        <div id="title-more" className={SECTION}>
          <TitleShelf title={getString("titles_more_like_this")} items={title.recommendations} savedIds={savedIds} idOf={posterId} browsing />
        </div>
      ) : null}
      {title.similar.length > 0 ? (
        <div className={SECTION}>
          <TitleShelf title={getString("titles_similar")} items={title.similar} savedIds={savedIds} idOf={posterId} lazy browsing />
        </div>
      ) : null}
    </>
  );
}

function sections(title: Details): DetailsSection[] {
  return [
    title.kind === "tv" ? { id: "title-episodes", label: getString("titles_episodes") } : null,
    title.kind === "tv" && (title as ShowDetails).seasons.some((season) => season.number > 0)
      ? { id: "title-ratings", label: getString("titles_section_ratings") }
      : null,
    title.cast.length > 0 ? { id: "title-cast", label: getString("titles_section_cast") } : null,
    { id: "title-details", label: getString("titles_section_details") },
    title.recommendations.length > 0 ? { id: "title-more", label: getString("titles_more_like_this") } : null,
  ].filter((s): s is DetailsSection => s !== null);
}

function linkedEpisode(query: URLSearchParams): { season: number; episode: number } | null {
  const season = Number(query.get("season"));
  const episode = Number(query.get("episode"));
  return Number.isInteger(season) && season >= 0 && query.has("season") && Number.isInteger(episode) && episode > 0 ? { season, episode } : null;
}

function TitlePage({ title, isAnime }: { title: Details; isAnime: boolean }) {
  const rows = useTitlesStore((s) => s.progress[titleKey(title.kind, title.tmdb)]);
  const setWatched = useTitlesStore((s) => s.setWatched);
  const anime = useAnimeDetails(title.kind, title.tmdb, isAnime).data ?? null;
  const savedIds = useSavedIds();
  const show = title.kind === "tv" ? (title as ShowDetails) : null;
  const movie = title.kind === "movie" ? (title as MovieDetails) : null;
  const watched = movie ? watchedIds(rows).has(movie.id) : false;
  const regularSeasons = show ? show.seasons.filter((season) => season.number > 0).length : 0;
  const play = show ? showPlay(show, rows) : moviePlay(movie!, rows);
  // A notification or link can point at one episode: ?season=2&episode=5.
  const [query, setQuery] = useSearchParams();
  const linked = show ? linkedEpisode(query) : null;
  const openEpisode = (season: number, episode: number) => setQuery({ season: String(season), episode: String(episode) }, { replace: true });

  const rating = title.rating ? `★ ${title.rating.toFixed(1)}` : null;
  const openDownload = useTitleDownloadDialogStore((s) => s.open);
  // null: closed; otherwise whether the watch starts as a rewatch.
  const [logging, setLogging] = useState<boolean | null>(null);
  const matchedFiles = useMatchedFiles();
  const movieFile = movie ? matchedFiles.get(movie.id) : undefined;
  // Play opens the viewer's own file when there is one, so nothing is searched ahead for it.
  const playFile = play ? matchedFiles.get(play.request.mediaId)?.file : undefined;
  useStreamPrefetch(playFile ? null : (play?.request.mediaId ?? null), resumeAtSec(rows?.find((row) => row.mediaId === play?.request.mediaId)));
  const watch = useTitleWatchStore((s) => s.watch);

  return (
    <>
      <DetailsHero
        title={title.title}
        backdrop={title.backdrop}
        logo={title.logo}
        genres={title.genres}
        tagline={title.tagline}
        overview={title.overview}
        note={joinIsolated([credits(title), show ? nextEpisodeNote(show.nextEpisode) : null]) || null}
        meta={
          show
            ? [
                getString("titles_kind_tv"),
                show.year ? String(show.year) : null,
                show.certification,
                regularSeasons > 0 ? getPlural("titles_seasons_count", regularSeasons) : null,
                show.episodeCount ? getPlural("titles_episodes_count", show.episodeCount) : null,
                rating,
              ]
            : [
                getString("titles_kind_movie"),
                movie!.year ? String(movie!.year) : null,
                movie!.certification,
                movie!.runtimeMin ? getString("titles_runtime_minutes", movie!.runtimeMin) : null,
                rating,
                creditScenesFact(creditScenes(movie!.keywords)),
              ]
        }
        actions={
          <>
            <PlayButton play={play} />
            {movieFile && play ? <PlayFileButton matched={movieFile} onPlay={() => watch(play.request)} /> : null}
            <TrailerButton title={title} />
            {movie ? (
              <TitleDownloadButton iconOnly mediaId={movie.id} title={movie.title} onDownload={() => openDownload({ kind: "one", target: movieTarget(movie) })} />
            ) : null}
            <RemindButton title={title} details={show ? { show } : { movie: movie! }} />
            <ListsButton title={title} />
          </>
        }
        tracker={
          <TitleTrackRow
            title={title}
            onRewatch={() => setLogging(true)}
            leading={
              <>
                <TrackStatusButton title={title} onLogWatch={() => setLogging(false)} extraActions={[changePosterAction(title)]} />
                {movie ? (
                  <WatchedButton
                    compact
                    watched={watched}
                    label={{ on: getString("titles_watched"), off: getString("titles_watched") }}
                    onToggle={() => void setWatched("movie", movie.tmdb, [movie.id], !watched)}
                  />
                ) : null}
              </>
            }
          />
        }
      />
      {logging !== null ? (
        <LogWatchDialog target={{ mediaId: title.id, title: title.title, poster: title.poster }} rewatch={logging} onClose={() => setLogging(null)} />
      ) : null}
      <SectionNav sections={sections(title)} />
      <div className="flex flex-col gap-10 pt-8">
        {show ? (
          <div id="title-episodes" className={SECTION}>
            <ShowSeasons show={show} startSeason={linked?.season ?? play?.request.episode?.season ?? null} focusEpisode={linked?.episode ?? null} />
          </div>
        ) : null}
        {show && regularSeasons > 0 ? (
          <div className={SECTION}>
            <EpisodeRatings id="title-ratings" show={show} onOpen={openEpisode} />
          </div>
        ) : null}
        <div className={SECTION}>
          <CastShelf id="title-cast" cast={title.cast} crew={title.crew} />
        </div>
        {anime ? (
          <div className={SECTION}>
            <CharactersShelf characters={anime.characters} />
          </div>
        ) : null}
        <DetailsSectionView id="title-details" title={title} anime={anime} />
        <Rows title={title} anime={anime} savedIds={savedIds} />
      </div>
    </>
  );
}

function useTmdbParam(): { kind: "movie" | "tv" | null; tmdb: number | null } {
  const params = useParams();
  const kind = params.kind === "movie" || params.kind === "tv" ? params.kind : null;
  const tmdb = Number(params.tmdb);
  return { kind, tmdb: Number.isSafeInteger(tmdb) && tmdb > 0 ? tmdb : null };
}

/** Japanese animation, which AniList knows: shows flag it, movies by language and genre. */
function looksLikeAnime(title: Details): boolean {
  if (title.kind === "tv") return (title as ShowDetails).anime;
  return title.originalLanguage === "ja";
}

/** A title rated above the viewer's age limit waits behind a notice until shown anyway. */
function AgeLimitGate({ title, children }: { title: Details; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  if (!title.aboveLimit || shown) return <>{children}</>;
  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
      <EmptyState icon={ShieldAlert} title={getString("titles_above_limit_title")} body={getString("titles_above_limit_body", title.certification ?? "")}>
        <Button variant="tonal" onClick={() => setShown(true)}>
          {getString("titles_above_limit_show")}
        </Button>
      </EmptyState>
    </div>
  );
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
  const title: Details | null = movie.data ?? show.data;

  return (
    // Keyed on the title, so following "More like this" starts the new page at the top.
    <div key={`${kind}:${tmdb}`} className="flex-1 overflow-y-auto">
      <div className="flex flex-col pb-20">
        {query.error && !query.data ? (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
            <TitlesError error={query.error} onRetry={query.reload} />
          </div>
        ) : title ? (
          <AgeLimitGate title={title}>
            <TitlePage title={title} isAnime={looksLikeAnime(title)} />
          </AgeLimitGate>
        ) : (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-10 sm:px-6 lg:px-8">
            <TitlesLoading rows={1} />
          </div>
        )}
        <div className="mx-auto mt-10 w-full max-w-[1600px] px-4 sm:px-6 lg:px-8">
          <TmdbAttribution />
        </div>
      </div>
    </div>
  );
}
