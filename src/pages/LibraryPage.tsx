import React, { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Bookmark, Clock, Disc3, Download, FolderOpen, HardDriveDownload, History, ListVideo, Music2, ThumbsUp } from "lucide-react";
import type { VideoSummary } from "../types/video";
import { getPlural, getString } from "../lib/i18n/index";
import { hiddenOnLibraryPage, useHiddenLibrarySections } from "../lib/librarySections";
import { useMusicEnabled, withMusic } from "../lib/useMusicContent";
import { useShortsEnabled, videosWithShorts } from "../lib/useShortsContent";
import { useLibrary, type LibraryPlaylist } from "../lib/useLibrary";
import { historyVideoToSong, type HistoryVideo } from "../lib/useHistory";
import { progressPercent } from "../lib/titles/continueCard";
import { useTitlesEnabled } from "../lib/titles/useTitlesEnabled";
import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { titleKey, useTitlesStore, watchedIds } from "../store/useTitlesStore";
import { useTitleWatchStore } from "../store/useTitleWatchStore";
import { nextSavedEpisode, savedPlayRequest } from "../lib/titles/savedTitles";
import type { SavedTitle } from "../lib/api/titleDownloads";
import type { TrackStatus } from "../lib/api/titleTracker";
import {
  albumDetailPath,
  storedAlbumToItem,
  type StoredAlbum,
} from "../store/useAlbumLibraryStore";
import { LIBRARY_CARD_WIDTH, LibraryShelf } from "../components/library/LibraryShelf";
import { DownloadVideoShelfRow, MusicDownloadShelfRow } from "../components/library/DownloadShelfRows";
import { RecapEntryCard } from "../components/recap/RecapEntryCard";
import { Button } from "../components/ui/Button";
import { VideoCard } from "../components/video/VideoCard";
import { PlaylistCard } from "../components/video/PlaylistCard";
import { MusicItemCard } from "../components/music/MusicItemCard";
import { ShortCard } from "../components/shorts/ShortCard";
import { TitlePosterCard } from "../components/titles/TitlePosterCard";
import { useSavedTitleGroups } from "../components/titles/downloads/TitleDownloadsSections";
import { formatBytes } from "../lib/downloadOptions";
import { joinIsolated } from "../lib/direction";
import { NotesShelf } from "../components/note/NotesShelf";
import { ShortsIcon } from "../components/ui/ShortsIcon";
import type { ShortVideoSummary } from "../types/video";
import { changePosterAction } from "../lib/titles/posters";

const videoIdOf = (item: { videoId?: string | null; id: string }) => item.videoId ?? item.id;


function HistoryShelfRow({
  items,
  onPlay,
  onAddToQueue,
}: {
  items: HistoryVideo[];
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
}) {
  const playQueue = useMusicPlayerStore((s) => s.playQueue);
  const musicSongs = useMemo(
    () => items.filter((item) => item.isMusic).map(historyVideoToSong),
    [items],
  );

  return (
    <>
      {items.map((item, index) => {
        if (item.isMusic) {
          const song = historyVideoToSong(item);
          const queueIndex = Math.max(
            0,
            musicSongs.findIndex((s) => videoIdOf(s) === videoIdOf(song)),
          );
          return (
            <div key={`${item.id}-${index}`} className="w-[160px] md:w-[200px] shrink-0">
              <MusicItemCard
                variant="song"
                item={song}
                fill
                onPlay={() => void playQueue(musicSongs, queueIndex)}
              />
            </div>
          );
        }
        return (
          <div key={`${item.id}-${index}`} className="w-[280px] md:w-[320px] shrink-0">
            <VideoCard
              video={item}
              onPlay={onPlay}
              onAddToQueue={onAddToQueue}
              variant="grid"
              hideChannelAvatar
              thumbnailWidth={LIBRARY_CARD_WIDTH}
            />
          </div>
        );
      })}
    </>
  );
}

interface LibraryPageProps {
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
}

function VideoShelfRow({
  videos,
  onPlay,
  onAddToQueue,
}: {
  videos: VideoSummary[];
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
}) {
  return (
    <>
      {videos.map((video, index) => (
        <div
          key={`${video.id}-${index}`}
          className="w-[280px] md:w-[320px] shrink-0"
        >
          <VideoCard
            video={video}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            variant="grid"
            hideChannelAvatar
            thumbnailWidth={LIBRARY_CARD_WIDTH}
          />
        </div>
      ))}
    </>
  );
}

function PlaylistShelfRow({ playlists }: { playlists: LibraryPlaylist[] }) {
  return (
    <>
      {playlists.map((playlist) => (
        <div key={playlist.id} className="w-[200px] shrink-0">
          <PlaylistCard playlist={playlist} thumbnailWidth={200} />
        </div>
      ))}
    </>
  );
}

function AlbumShelfRow({
  albums,
  onOpenAlbum,
}: {
  albums: StoredAlbum[];
  onOpenAlbum: (album: StoredAlbum) => void;
}) {
  return (
    <>
      {albums.map((album) => (
        <div key={album.id} className="w-[160px] md:w-[200px] shrink-0">
          <MusicItemCard
            variant="album"
            item={storedAlbumToItem(album)}
            fill
            onOpen={() => onOpenAlbum(album)}
            onPlay={() => onOpenAlbum(album)}
          />
        </div>
      ))}
    </>
  );
}

const ACTIVE_STATUSES: ReadonlySet<TrackStatus> = new Set(["watching", "plan", "paused"]);

/** Movies and shows still to finish (Watching, Plan to watch, Paused), newest first, while Movies & TV is on. */
function TitlesWatchlistShelf() {
  const all = useTitlesStore((s) => s.library);
  const library = useMemo(() => all.filter((entry) => ACTIVE_STATUSES.has(entry.status)), [all]);
  const loaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const continueItems = useTitlesStore((s) => s.continueItems);
  const loadContinue = useTitlesStore((s) => s.loadContinue);
  useEffect(() => {
    void loadLibrary();
    void loadContinue();
  }, [loadLibrary, loadContinue]);
  // Titles left part way show how far along they are.
  const progress = useMemo(
    () => new Map((continueItems ?? []).filter((c) => !c.upNext).map((c) => [c.title.id, progressPercent(c)])),
    [continueItems],
  );
  return (
    <LibraryShelf
      title={getString("library_titles_watchlist_label")}
      icon={Bookmark}
      viewAllTo="/library/titles"
      isEmpty={loaded && library.length === 0}
      emptyLabel={getString("titles_watchlist_empty_body")}
    >
      {library.map((entry) => (
        <div key={entry.id} className="w-[150px] shrink-0 md:w-[176px]">
          <TitlePosterCard item={entry} progress={progress.get(entry.id)} extraActions={[changePosterAction(entry)]} />
        </div>
      ))}
    </LibraryShelf>
  );
}

/** A saved show plays the first saved episode not watched yet. */
async function playSavedShow(tmdb: number, saved: SavedTitle[]) {
  await useTitlesStore.getState().loadProgress("tv", tmdb).catch(() => undefined);
  const next = nextSavedEpisode(saved, watchedIds(useTitlesStore.getState().progress[titleKey("tv", tmdb)]));
  if (next) useTitleWatchStore.getState().watch(savedPlayRequest(next));
}

/** Saved movies and shows, newest first, while Movies & TV is on; a card plays what was saved. */
function TitleDownloadsShelf() {
  const navigate = useNavigate();
  const { movies, shows } = useSavedTitleGroups("");
  const watch = useTitleWatchStore((s) => s.watch);
  const items = [
    ...movies.map((movie) => ({
      key: movie.mediaId,
      item: { kind: "movie" as const, tmdb: movie.tmdbId, title: movie.title, year: movie.year, poster: movie.posterUrl },
      caption: joinIsolated([movie.height ? getString("titles_quality_height", movie.height) : null, formatBytes(movie.sizeBytes)]),
      onOpen: () => watch(savedPlayRequest(movie)),
      extraActions: undefined,
    })),
    ...shows.map((show) => ({
      key: `tv:${show.tmdb}`,
      item: { kind: "tv" as const, tmdb: show.tmdb, title: show.title, year: show.year, poster: show.poster },
      caption: joinIsolated([getPlural("titles_episodes_count", show.episodes), formatBytes(show.bytes)]),
      onOpen: () => void playSavedShow(show.tmdb, show.saved),
      extraActions: [{ id: "saved-episodes", label: getString("titles_saved_episodes"), icon: <HardDriveDownload size={18} />, group: "go" as const, onSelect: () => navigate("/downloads") }],
    })),
  ];
  return (
    <LibraryShelf
      title={getString("library_title_downloads_label")}
      icon={HardDriveDownload}
      viewAllTo="/downloads"
      isEmpty={items.length === 0}
      emptyLabel={getString("library_title_downloads_empty")}
    >
      {items.map(({ key, item, caption, onOpen, extraActions }) => (
        <div key={key} className="w-[150px] shrink-0 md:w-[176px]">
          <TitlePosterCard item={item} caption={caption} onOpen={onOpen} extraActions={extraActions} />
        </div>
      ))}
    </LibraryShelf>
  );
}

function libraryStats(playlists: number, albums: number, shorts: number, shortsEnabled: boolean, musicEnabled: boolean) {
  if (musicEnabled) {
    return shortsEnabled
      ? getString("library_stats_summary", playlists, albums, shorts)
      : getString("library_stats_summary_no_shorts", playlists, albums);
  }
  return shortsEnabled
    ? getString("library_stats_summary_no_albums", playlists, shorts)
    : getString("library_stats_summary_playlists_only", playlists);
}

function ShortsShelfRow({ shorts }: { shorts: ShortVideoSummary[] }) {
  return (
    <>
      {shorts.map((short) => (
        <ShortCard
          finiteQueue
          key={short.id}
          short={short}
          queue={shorts}
          variant="shelf"
        />
      ))}
    </>
  );
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onPlay, onAddToQueue }) => {
  const navigate = useNavigate();
  const {
    history,
    playlists,
    savedAlbums,
    watchLater,
    liked,
    savedShorts,
    videoDownloads,
    musicDownloads,
    loading,
  } = useLibrary();

  const shortsEnabled = useShortsEnabled();
  const musicEnabled = useMusicEnabled();
  const titlesEnabled = useTitlesEnabled();
  const hidden = hiddenOnLibraryPage(useHiddenLibrarySections(), shortsEnabled, musicEnabled, titlesEnabled);

  const isEmpty = (length: number) => !loading && length === 0;

  const statsText = libraryStats(playlists.length, savedAlbums.length, savedShorts.length, shortsEnabled, musicEnabled);
  const historyShown = withMusic(videosWithShorts(history, shortsEnabled), musicEnabled);
  const likedShown = withMusic(liked, musicEnabled);

  const handleOpenAlbum = (album: StoredAlbum) => {
    navigate(albumDetailPath(album));
  };

  return (
    <div className="max-w-[1800px] mx-auto px-6 md:px-8 pt-8 pb-12 flex flex-col gap-10">
      <header className="flex items-center gap-5">

        <div className="min-w-0">
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-chrome-neutral-100">
            {getString("library_page_title")}
          </h1>
          <p className="mt-2 text-sm text-chrome-neutral-400">{statsText}</p>
        </div>
        <Button type="button" variant="tonal" className="ms-auto shrink-0" onClick={() => navigate("/local-media")}>
          <FolderOpen size={16} />
          {getString("library_local_media_label")}
        </Button>
      </header>

      <RecapEntryCard />

      {!hidden.has("HISTORY") && (
        <LibraryShelf
          title={getString("library_history_label")}
          icon={History}
          viewAllTo="/history"
          isEmpty={isEmpty(historyShown.length)}
        >
          <HistoryShelfRow items={historyShown} onPlay={onPlay} onAddToQueue={onAddToQueue} />
        </LibraryShelf>
      )}

      {!hidden.has("PLAYLISTS") && (
        <LibraryShelf
          title={getString("library_playlists_label")}
          icon={ListVideo}
          viewAllTo="/playlists"
          isEmpty={isEmpty(playlists.length)}
        >
          <PlaylistShelfRow playlists={playlists} />
        </LibraryShelf>
      )}

      {!hidden.has("TITLES_WATCHLIST") && <TitlesWatchlistShelf />}

      {!hidden.has("ALBUMS") && (
        <LibraryShelf
          title={getString("albums_title")}
          icon={Disc3}
          viewAllTo="/albums"
          isEmpty={isEmpty(savedAlbums.length)}
        >
          <AlbumShelfRow albums={savedAlbums} onOpenAlbum={handleOpenAlbum} />
        </LibraryShelf>
      )}

      {!hidden.has("SAVED_SHORTS") && (
        <LibraryShelf
          title={getString("library_saved_shorts_label")}
          icon={ShortsIcon}
          viewAllTo="/saved-shorts"
          isEmpty={isEmpty(savedShorts.length)}
        >
          <ShortsShelfRow shorts={savedShorts} />
        </LibraryShelf>
      )}

      {!hidden.has("WATCH_LATER") && (
        <LibraryShelf
          title={getString("library_watch_later_label")}
          icon={Clock}
          viewAllTo="/watch-later"
          isEmpty={isEmpty(watchLater.length)}
        >
          <VideoShelfRow videos={watchLater} onPlay={onPlay} onAddToQueue={onAddToQueue} />
        </LibraryShelf>
      )}

      {!hidden.has("LIKES") && (
        <LibraryShelf
          title={getString("library_likes_label")}
          icon={ThumbsUp}
          viewAllTo="/liked"
          isEmpty={isEmpty(likedShown.length)}
        >
          <HistoryShelfRow items={likedShown} onPlay={onPlay} onAddToQueue={onAddToQueue} />
        </LibraryShelf>
      )}

      {!hidden.has("NOTES") && <NotesShelf />}

      {!hidden.has("VIDEO_DOWNLOADS") && (
        <LibraryShelf
          title={getString("library_video_downloads_label")}
          icon={Download}
          viewAllTo="/downloads"
          isEmpty={isEmpty(videoDownloads.length)}
        >
          <DownloadVideoShelfRow videos={videoDownloads} onPlay={onPlay} />
        </LibraryShelf>
      )}

      {!hidden.has("MUSIC_DOWNLOADS") && (
        <LibraryShelf
          title={getString("library_music_downloads_label")}
          icon={Music2}
          viewAllTo="/downloads"
          isEmpty={isEmpty(musicDownloads.length)}
        >
          <MusicDownloadShelfRow songs={musicDownloads} />
        </LibraryShelf>
      )}

      {!hidden.has("TITLE_DOWNLOADS") && <TitleDownloadsShelf />}
    </div>
  );
};

export default LibraryPage;
