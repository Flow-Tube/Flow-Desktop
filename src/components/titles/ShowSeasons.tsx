import { useMemo, useState } from "react";
import { ArrowDownToLine, Circle, CircleCheck, ListChecks, NotebookPen, Star } from "lucide-react";

import type { Episode, ShowDetails } from "../../lib/api/titles";
import { getPlural, getString } from "../../lib/i18n/index";
import { useSeason } from "../../lib/titles/useTitles";
import { titleKey, useTitlesStore, watchedIds } from "../../store/useTitlesStore";
import { useTitleWatchStore } from "../../store/useTitleWatchStore";
import { useTitleDownloadDialogStore } from "../../store/useTitleDownloadDialogStore";
import { jobOf, savedTitleOf, useTitleDownloadsStore } from "../../store/useTitleDownloadsStore";
import { episodeTarget } from "../../lib/titles/titleDownloadRequest";
import { Button } from "../ui/Button";
import { EpisodeDownloadButton } from "./downloads/TitleDownloadButton";
import { Select } from "../ui/Select";
import { EpisodeList } from "./EpisodeList";
import { EpisodeScroller } from "./EpisodeScroller";
import { PlayFileButton } from "./PlayFileButton";
import { TitlesError } from "./TitleStates";
import { WatchedButton } from "./TitleActions";
import { LogWatchDialog } from "./tracker/LogWatchDialog";
import { RateEpisodeDialog } from "./tracker/RateEpisodeDialog";
import type { MediaMenuAction } from "../ui/MediaMenu";
import { SkeletonLoader } from "../ui/SkeletonLoader";
import { episodeId } from "../../lib/titleId";
import { SETTINGS } from "../../lib/settings/schema";
import { visibleEpisodes } from "../../lib/titles/spoilers";
import { useBoolPref } from "../../lib/usePreference";
import { useMatchedFiles } from "../../lib/titles/useMatchedFiles";
import { useEpisodeFlags, useHideFiller, withoutFiller } from "../../lib/titles/filler";

/** The first regular season, or specials when that is all there is. */
function firstSeason(show: ShowDetails): number | null {
  const regular = show.seasons.find((season) => season.number > 0);
  return regular?.number ?? show.seasons[0]?.number ?? null;
}

/** The first episode not yet watched, once some are: where a long season's list opens. */
function nextUp(episodes: Episode[], watched: ReadonlySet<string>): string | null {
  if (!episodes.some((episode) => watched.has(episode.id))) return null;
  return episodes.find((episode) => !watched.has(episode.id))?.id ?? null;
}

/** `startSeason` is the season shown first: a linked one, or the one Play would start. */
export function ShowSeasons({ show, startSeason = null, focusEpisode = null }: { show: ShowDetails; startSeason?: number | null; focusEpisode?: number | null }) {
  const matchedFiles = useMatchedFiles();
  const [picked, setPicked] = useState<number | null>(null);
  // A new link (a ratings cell, a notification) takes over from a season picked by hand.
  const [linkSeen, setLinkSeen] = useState({ startSeason, focusEpisode });
  if (linkSeen.startSeason !== startSeason || linkSeen.focusEpisode !== focusEpisode) {
    setLinkSeen({ startSeason, focusEpisode });
    setPicked(null);
  }
  const seasonNumber = picked ?? startSeason ?? firstSeason(show);
  const season = useSeason(show.tmdb, seasonNumber);
  const rows = useTitlesStore((s) => s.progress[titleKey("tv", show.tmdb)]);
  const setWatched = useTitlesStore((s) => s.setWatched);
  const markShow = useTitlesStore((s) => s.markShow);
  const loadProgress = useTitlesStore((s) => s.loadProgress);
  const [rating, setRating] = useState<Episode | null>(null);
  const [logging, setLogging] = useState<Episode | null>(null);
  const [hideWatched] = useBoolPref(SETTINGS.TITLES_HIDE_WATCHED, false);
  const [hideFiller] = useHideFiller();
  const flags = useEpisodeFlags(show.tmdb, seasonNumber, show.anime);
  const watched = useMemo(() => watchedIds(rows), [rows]);
  const progress = useMemo(
    () => new Map((rows ?? []).filter((row) => !row.watched && row.durationMs > 0).map((row) => [row.mediaId, (row.positionMs / row.durationMs) * 100])),
    [rows],
  );

  const watch = useTitleWatchStore((s) => s.watch);
  const openDownload = useTitleDownloadDialogStore((s) => s.open);
  const savedTitles = useTitleDownloadsStore((s) => s.saved);
  const jobs = useTitleDownloadsStore((s) => s.jobs);

  if (seasonNumber === null) return null;

  const episodes = season.data?.episodes ?? [];
  const allWatched = episodes.length > 0 && episodes.every((episode) => watched.has(episode.id));
  const unwatched = visibleEpisodes(episodes, watched, hideWatched);
  const listed = withoutFiller(unwatched, flags, hideFiller);
  const focusId = focusEpisode !== null && seasonNumber === startSeason ? episodeId(show.tmdb, seasonNumber, focusEpisode) : null;
  const toggle = (episode: Episode) => void setWatched("tv", show.tmdb, [episode.id], !watched.has(episode.id));
  const detailOf = (episode: Episode) =>
    getString("titles_episode_detail", seasonNumber, episode.number, episode.name || getString("titles_episode_number", episode.number));
  const play = (episode: Episode) =>
    watch({
      mediaId: episode.id,
      kind: "tv",
      tmdb: show.tmdb,
      title: show.title,
      detail: detailOf(episode),
      episode: { season: seasonNumber, number: episode.number },
    });
  const downloadOne = (episode: Episode) => openDownload({ kind: "one", target: episodeTarget(show, seasonNumber, episode, detailOf(episode)) });
  // A season download leaves out episodes already saved or on their way, and ones not aired yet.
  const toDownload = episodes.filter(
    (episode) => !savedTitleOf(savedTitles, episode.id) && !jobOf(jobs, episode.id) && (!episode.airDate || Date.parse(episode.airDate) <= Date.now()),
  );
  const downloadSeason = () =>
    openDownload({
      kind: "season",
      label: `${show.title} · ${seasonLabel(seasonNumber, season.data?.name ?? "")}`,
      artwork: show.backdrop ?? show.poster,
      targets: toDownload.map((episode) => episodeTarget(show, seasonNumber, episode, detailOf(episode))),
    });
  const menuActions = (episode: Episode): MediaMenuAction[] => {
    const done = watched.has(episode.id);
    return [
      {
        id: "watched",
        label: getString(done ? "titles_mark_unwatched" : "titles_mark_watched"),
        icon: done ? <CircleCheck size={18} /> : <Circle size={18} />,
        active: done,
        onSelect: () => toggle(episode),
      },
      {
        id: "up-to-here",
        label: getString("titles_mark_up_to_here"),
        icon: <ListChecks size={18} />,
        onSelect: () => markShow(show.tmdb, { season: seasonNumber, episode: episode.number }),
      },
      { id: "rate", label: getString("titles_rate_episode"), icon: <Star size={18} />, group: "go", onSelect: () => setRating(episode) },
      { id: "log-watch", label: getString("titles_log_watch"), icon: <NotebookPen size={18} />, group: "go", onSelect: () => setLogging(episode) },
    ];
  };
  const toggleSeason = () => void setWatched("tv", show.tmdb, episodes.map((episode) => episode.id), !allWatched);
  const seasonLabel = (number: number, name: string) =>
    number === 0 ? getString("titles_specials") : name || getString("titles_season_number", number);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_episodes")}</h2>
          {show.seasons.length > 1 ? (
            <Select
              value={String(seasonNumber)}
              onChange={(value) => setPicked(Number(value))}
              options={show.seasons.map((s) => ({
                value: String(s.number),
                label: `${seasonLabel(s.number, s.name)} (${getPlural("titles_episodes_count", s.episodeCount)})`,
              }))}
            />
          ) : null}
        </div>
        {episodes.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {toDownload.length > 0 ? (
              <Button type="button" variant="tonal" onClick={downloadSeason} className="focus-visible:ring-2 focus-visible:ring-primary">
                <ArrowDownToLine size={16} />
                {getString("titles_download_season", toDownload.length)}
              </Button>
            ) : null}
            <WatchedButton
              watched={allWatched}
              onToggle={toggleSeason}
              label={{ on: getString("titles_season_watched"), off: getString("titles_mark_season_watched") }}
            />
          </div>
        ) : null}
      </div>
      {season.error && !season.data ? (
        <TitlesError error={season.error} onRetry={season.reload} />
      ) : !season.data ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonLoader key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : episodes.length === 0 ? (
        <p className="text-sm text-chrome-neutral-400">{getString("titles_no_episodes")}</p>
      ) : listed.length === 0 ? (
        <p className="text-sm text-chrome-neutral-400">{getString(unwatched.length > 0 ? "titles_season_all_filler_hidden" : "titles_season_all_watched_hidden")}</p>
      ) : (
        <EpisodeScroller key={seasonNumber} count={listed.length} startId={focusId ?? nextUp(listed, watched)}>
        <EpisodeList
          episodes={listed}
          watched={watched}
          progress={progress}
          flags={flags}
          onToggle={toggle}
          onPlay={play}
          menuActions={menuActions}
          focusId={focusId}
          extraAction={(episode) => {
            const file = matchedFiles.get(episode.id);
            return (
              <>
                {file ? <PlayFileButton matched={file} onPlay={() => play(episode)} compact /> : null}
                <EpisodeDownloadButton mediaId={episode.id} title={`${show.title} · ${detailOf(episode)}`} onDownload={() => downloadOne(episode)} />
              </>
            );
          }}
        />
        </EpisodeScroller>
      )}
      {rating ? <RateEpisodeDialog kind="tv" tmdb={show.tmdb} mediaId={rating.id} name={detailOf(rating)} onClose={() => setRating(null)} /> : null}
      {logging ? (
        <LogWatchDialog
          target={{ mediaId: logging.id, title: show.title, poster: show.poster, subtitle: detailOf(logging) }}
          onClose={() => setLogging(null)}
          onSaved={() => void loadProgress("tv", show.tmdb)}
        />
      ) : null}
    </section>
  );
}
