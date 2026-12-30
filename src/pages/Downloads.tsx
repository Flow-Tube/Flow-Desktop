import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { downloadedMusicCollectionPath } from "../lib/musicRoutes";
import { Download as DownloadIcon, FolderSearch, Loader2, ListChecks, Search, Trash2 } from "lucide-react";

import type { VideoSummary } from "../types/video";
import type { SongItem } from "../types/music";
import type { DownloadProgress } from "../lib/api/downloads";
import { getString } from "../lib/i18n/index";
import {
  downloadRecordToSong,
  downloadRecordToVideo,
  isActiveStatus,
  useDownloadsLibrary,
} from "../lib/useDownloads";
import {
  collectionProgress,
  useDownloadCollectionsLibrary,
} from "../lib/useCollectionDownloads";
import { useDownloadStore } from "../store/useDownloadStore";
import { useCollectionDownloadStore } from "../store/useCollectionDownloadStore";
import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { useMusicEnabled } from "../lib/useMusicContent";
import { SelectableRow } from "../components/common/SelectableRow";
import { Button } from "../components/ui/Button";
import { Select } from "../components/ui/Select";
import { SearchInput } from "../components/ui/SearchInput";
import { CategoryChips } from "../components/layout/CategoryChips";
import { useDebounce } from "../lib/useDebounce";
import { visibleDownloadedVideos } from "../lib/downloadVisibleVideos";
import {
  DOWNLOAD_SORTS,
  downloadDetail,
  downloadSortLabel,
  loadDownloadSort,
  saveDownloadSort,
  sortDownloadRecords,
  type DownloadSort,
} from "../lib/downloadsSort";
import { useDownloadRecovery } from "../lib/useDownloadRecovery";
import { DownloadProgressOverlay } from "../components/downloads/DownloadProgressOverlay";
import { VideoCard } from "../components/video/VideoCard";
import { DownloadCollectionCard } from "../components/downloads/DownloadCollectionCard";
import { MusicItemCard } from "../components/music/MusicItemCard";
import { useGridStyle } from "../lib/useGridColumns";
import { useTitlesEnabled } from "../lib/titles/useTitlesEnabled";
import { useTitleDownloadsStore } from "../store/useTitleDownloadsStore";
import { TitleDownloadsSections, useSavedTitleGroups } from "../components/titles/downloads/TitleDownloadsSections";
import { useTitleDownloadActions } from "../lib/titles/useTitleDownloadState";

type DownloadsFilter = "all" | "videos" | "music" | "titles" | "playlists" | "albums";

interface DownloadsProps {
  onPlay: (video: VideoSummary) => void;
}

interface VideoEntry {
  key: string;
  recordId?: number;
  video: VideoSummary;
  progress?: DownloadProgress;
  detail?: string;
}

interface MusicEntry {
  key: string;
  recordId?: number;
  song: SongItem;
}

function progressToVideo(progress: DownloadProgress): VideoSummary {
  return {
    id: progress.videoId ?? progress.id,
    title: progress.title,
    channelName: "",
    thumbnailUrl: progress.thumbnailUrl,
    durationSeconds: null,
  };
}

function progressToSong(progress: DownloadProgress): SongItem {
  return {
    id: progress.videoId ?? progress.id,
    title: progress.title,
    artists: [],
    album: null,
    duration: null,
    musicVideoType: null,
    thumbnail: progress.thumbnailUrl ?? "",
    explicit: false,
    videoId: progress.videoId,
    playlistId: null,
    params: null,
  };
}

function matchesQuery(query: string, title: string, author?: string | null): boolean {
  if (!query) return true;
  return `${title} ${author ?? ""}`.toLowerCase().includes(query);
}

const songMatchesQuery = (query: string, song: MusicEntry["song"]) =>
  matchesQuery(query, song.title, song.artists.map((artist) => artist.name).join(" "));

export const Downloads: React.FC<DownloadsProps> = ({ onPlay }) => {
  const navigate = useNavigate();
  const cardGridStyle = useGridStyle();
  const collectionGridStyle = useGridStyle({ density: "dense" });
  const { records, loading, removeWithUndo, clear } = useDownloadsLibrary();
  const recovery = useDownloadRecovery();
  const { records: collectionRecords, remove: removeCollections } = useDownloadCollectionsLibrary();
  const collectionRuns = useCollectionDownloadStore((state) => state.runs);
  const active = useDownloadStore((state) => state.active);
  const playQueue = useMusicPlayerStore((state) => state.playQueue);

  const [searchQuery, setSearchQuery] = useState("");
  const [chosenFilter, setFilter] = useState<DownloadsFilter>("all");
  const [params] = useSearchParams();
  const locationKey = useLocation().key;
  const focusTitle = params.get("title");
  const linkedTitles = params.get("filter") === "titles";
  const musicEnabled = useMusicEnabled();
  const titlesEnabled = useTitlesEnabled();
  const filter: DownloadsFilter =
    (!musicEnabled && (chosenFilter === "music" || chosenFilter === "albums")) || (!titlesEnabled && chosenFilter === "titles") ? "all" : chosenFilter;
  const savedTitles = useTitleDownloadsStore((state) => state.saved);
  // The dock links here at a movie or show; the key makes a second click on the same link scroll again.
  useEffect(() => {
    if (linkedTitles) setFilter("titles");
  }, [linkedTitles, locationKey]);
  useEffect(() => {
    if (!focusTitle) return;
    const frame = requestAnimationFrame(() =>
      document.querySelector(`[data-title-download="${CSS.escape(focusTitle)}"]`)?.scrollIntoView({ block: "start" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [focusTitle, locationKey, savedTitles]);
  const removeTitles = useTitleDownloadsStore((state) => state.remove);
  const titleActions = useTitleDownloadActions();
  const [sort, setSort] = useState<DownloadSort>(loadDownloadSort);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [selectedTitles, setSelectedTitles] = useState<Set<string>>(new Set());
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const filters = useMemo(
    () => [
      { key: "all" as const, label: getString("history_filter_all") },
      { key: "videos" as const, label: getString("history_filter_videos") },
      ...(musicEnabled ? [{ key: "music" as const, label: getString("history_filter_music") }] : []),
      ...(titlesEnabled ? [{ key: "titles" as const, label: getString("downloads_filter_titles") }] : []),
      { key: "playlists" as const, label: getString("downloads_filter_playlists") },
      ...(musicEnabled ? [{ key: "albums" as const, label: getString("downloads_filter_albums") }] : []),
    ],
    [musicEnabled, titlesEnabled],
  );
  const activeLabel = filters.find((entry) => entry.key === filter)?.label ?? filters[0]?.label ?? "";

  const query = useDebounce(searchQuery, 200).trim().toLowerCase();

  const inProgress = useMemo(
    () => Object.values(active).filter((item) => isActiveStatus(item.status)),
    [active],
  );

  const sortedRecords = useMemo(() => sortDownloadRecords(records, sort), [records, sort]);

  const collectionTitleByDbId = useMemo(() => {
    const map = new Map<number, string>();
    for (const collection of collectionRecords) map.set(collection.id, collection.title);
    return map;
  }, [collectionRecords]);

  // The saved downloads are built apart from the ones in progress. Progress arrives four times
  // a second, and building both together gave every saved card a new object each time, which
  // re-rendered the whole library for as long as anything was downloading.
  const includePlaylistVideos = filter === "videos" || query.length > 0;
  const savedVideoEntries = useMemo<VideoEntry[]>(
    () =>
      visibleDownloadedVideos(sortedRecords, includePlaylistVideos)
        .map<VideoEntry>((record) => {
          const baseDetail = downloadDetail(record);
          const playlistTitle = record.collectionDbId != null ? collectionTitleByDbId.get(record.collectionDbId) : undefined;
          const detail = playlistTitle ? (baseDetail ? `${playlistTitle} · ${baseDetail}` : playlistTitle) : baseDetail;
          return {
            key: `record-${record.id}`,
            recordId: record.id,
            video: downloadRecordToVideo(record),
            detail,
          };
        })
        .filter((entry) => matchesQuery(query, entry.video.title, entry.video.channelName)),
    [sortedRecords, includePlaylistVideos, collectionTitleByDbId, query],
  );
  const videoEntries = useMemo<VideoEntry[]>(() => {
    const fromActive = inProgress
      .filter((item) => item.mediaKind === "video")
      .map<VideoEntry>((item) => ({ key: `active-${item.id}`, video: progressToVideo(item), progress: item }))
      .filter((entry) => matchesQuery(query, entry.video.title, entry.video.channelName));
    return fromActive.length > 0 ? [...fromActive, ...savedVideoEntries] : savedVideoEntries;
  }, [inProgress, savedVideoEntries, query]);

  const savedMusicEntries = useMemo<MusicEntry[]>(
    () =>
      sortedRecords
        .filter((record) => record.mediaKind !== "video" && record.collectionDbId == null)
        .map<MusicEntry>((record) => ({
          key: `record-${record.id}`,
          recordId: record.id,
          song: downloadRecordToSong(record),
        }))
        .filter((entry) => songMatchesQuery(query, entry.song)),
    [sortedRecords, query],
  );
  const musicEntries = useMemo<MusicEntry[]>(() => {
    const fromActive = inProgress
      .filter((item) => item.mediaKind !== "video")
      .map<MusicEntry>((item) => ({ key: `active-${item.id}`, song: progressToSong(item) }))
      .filter((entry) => songMatchesQuery(query, entry.song));
    return fromActive.length > 0 ? [...fromActive, ...savedMusicEntries] : savedMusicEntries;
  }, [inProgress, savedMusicEntries, query]);

  const musicSongs = useMemo(() => musicEntries.map((entry) => entry.song), [musicEntries]);

  const runByCollection = useMemo(() => {
    const map = new Map<string, (typeof collectionRuns)[number]>();
    for (const run of Object.values(collectionRuns)) map.set(`${run.kind}:${run.collectionId}`, run);
    return map;
  }, [collectionRuns]);

  const collectionEntries = useMemo(
    () =>
      collectionRecords
        .filter((record) => matchesQuery(query, record.title, record.author))
        .map((record) => ({
          record,
          progress: collectionProgress(record, runByCollection.get(`${record.kind}:${record.collectionId}`)),
        })),
    [collectionRecords, runByCollection, query],
  );
  const playlistEntries = useMemo(
    () => collectionEntries.filter((entry) => entry.record.kind === "playlist"),
    [collectionEntries],
  );
  const albumEntries = useMemo(
    () => collectionEntries.filter((entry) => entry.record.kind === "album"),
    [collectionEntries],
  );

  const openCollection = (kind: "playlist" | "album", collectionId: string) => {
    navigate(kind === "album" ? downloadedMusicCollectionPath(collectionId) : `/playlist/${collectionId}`);
  };

  const standaloneRecordCount = useMemo(
    () => records.filter((record) => record.collectionDbId == null).length,
    [records],
  );
  const selectableRecordCount = useMemo(
    () => (includePlaylistVideos ? savedVideoEntries.length : standaloneRecordCount),
    [includePlaylistVideos, savedVideoEntries.length, standaloneRecordCount],
  );

  const showVideos = (filter === "all" || filter === "videos") && videoEntries.length > 0;
  const showMusic = musicEnabled && (filter === "all" || filter === "music") && musicEntries.length > 0;
  const showPlaylists = (filter === "all" || filter === "playlists") && playlistEntries.length > 0;
  const showAlbums = musicEnabled && (filter === "all" || filter === "albums") && albumEntries.length > 0;
  const titleGroups = useSavedTitleGroups(query);
  const titleResults = titlesEnabled ? titleGroups.movies.length + titleGroups.shows.length : 0;
  const showTitles = (filter === "all" || filter === "titles") && titleResults > 0;
  const titleCount = titlesEnabled ? savedTitles.length : 0;
  const isEmpty = standaloneRecordCount === 0 && collectionRecords.length === 0 && titleCount === 0;
  const hasResults =
    titleResults > 0 ||
    videoEntries.length > 0 ||
    (musicEnabled && musicEntries.length > 0) ||
    playlistEntries.length > 0 ||
    (musicEnabled && albumEntries.length > 0);

  const toggleSelected = (id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleTitles = (mediaIds: string[]) => {
    setSelectedTitles((current) => {
      const next = new Set(current);
      for (const id of mediaIds) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const stopSelecting = () => {
    setSelecting(false);
    setSelectedIds(new Set());
    setSelectedTitles(new Set());
  };

  const selectedCount = selectedIds.size + selectedTitles.size;

  const deleteSelected = () => {
    if (selectedCount === 0) return;
    if (selectedIds.size > 0) removeWithUndo(Array.from(selectedIds));
    if (selectedTitles.size > 0) titleActions.remove(Array.from(selectedTitles));
    stopSelecting();
  };

  const handleClearAll = async () => {
    await clear();
    if (collectionRecords.length > 0) {
      await removeCollections(collectionRecords.map((record) => record.id));
    }
    if (titleCount > 0) await removeTitles(savedTitles.map((title) => title.mediaId)).catch(() => undefined);
    setShowClearConfirm(false);
    stopSelecting();
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto w-full">
        <header className="flex flex-col gap-5 border-b border-outline-soft pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100 lg:text-4xl">
              {getString("downloads_page_title")}
            </h1>
            <p className="mt-2 text-sm text-chrome-neutral-400">{getString("downloads_subtitle")}</p>
          </div>

          <div className="flex w-full flex-col gap-3 sm:flex-row lg:w-auto lg:items-center">
            <SearchInput
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={getString("downloads_search_placeholder")}
              containerClassName="w-full sm:w-72"
              disabled={loading || isEmpty}
            />

            {selecting ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  className="whitespace-nowrap"
                  onClick={deleteSelected}
                  disabled={selectedCount === 0}
                >
                  <Trash2 size={16} className="shrink-0" />
                  {getString("downloads_delete_selected", selectedCount)}
                </Button>
                <Button type="button" variant="ghost" className="whitespace-nowrap" onClick={stopSelecting}>
                  {getString("downloads_cancel_selection")}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {!isEmpty ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="whitespace-nowrap"
                    disabled={loading || recovery.running !== null}
                    onClick={() => void recovery.findEarlier()}
                  >
                    {recovery.running !== null ? <Loader2 size={16} className="shrink-0 animate-spin" /> : <FolderSearch size={16} className="shrink-0" />}
                    {getString(recovery.running !== null ? "downloads_find_earlier_running" : "downloads_find_earlier")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  className="whitespace-nowrap"
                  onClick={() => setSelecting(true)}
                  disabled={loading || selectableRecordCount + titleCount === 0}
                >
                  <ListChecks size={16} className="shrink-0" />
                  {getString("downloads_select")}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  className="whitespace-nowrap"
                  onClick={() => setShowClearConfirm(true)}
                  disabled={loading || isEmpty}
                >
                  <Trash2 size={16} className="shrink-0" />
                  {getString("clear_all")}
                </Button>
              </div>
            )}
          </div>
        </header>

        <div className="mt-6 mb-2 flex flex-col gap-4 md:flex-row md:items-center">
          {!loading && !isEmpty ? (
            <Select
              value={sort}
              onChange={(value) => {
                setSort(value as DownloadSort);
                saveDownloadSort(value as DownloadSort);
              }}
              options={DOWNLOAD_SORTS.map((option) => ({ value: option, label: downloadSortLabel(option) }))}
              className="w-full md:w-44"
            />
          ) : null}
        <CategoryChips
          categories={filters.map((entry) => entry.label)}
          activeCategory={activeLabel}
          onCategoryChange={(label) =>
            setFilter(filters.find((entry) => entry.label === label)?.key ?? "all")
          }
          sticky={false}
          className="py-0"
        />
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-32">
            <Loader2 className="h-9 w-9 animate-spin text-[var(--color-primary)]" />
            <p className="mt-4 text-sm font-medium text-chrome-neutral-500">{getString("downloads_loading")}</p>
          </div>
        ) : isEmpty ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-chrome-neutral-800 bg-surface-container-low p-10 text-center">
            <DownloadIcon className="mb-4 h-12 w-12 text-chrome-neutral-700" />
            <h3 className="font-bold text-chrome-neutral-300">{getString("downloads_empty_title")}</h3>
            <p className="mt-1 max-w-sm text-sm text-chrome-neutral-500">{getString("downloads_empty_body")}</p>
            <Button
              type="button"
              variant="secondary"
              className="mt-4"
              disabled={recovery.running !== null}
              onClick={() => void recovery.findEarlier()}
            >
              {recovery.running !== null ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              {getString(recovery.running !== null ? "downloads_find_earlier_running" : "downloads_find_earlier")}
            </Button>
          </div>
        ) : !hasResults ? (
          <div className="mt-8 rounded-2xl surface-panel p-8 text-center">
            <p className="text-sm font-medium text-chrome-neutral-300">{getString("downloads_no_results")}</p>
          </div>
        ) : (
          <div className="mt-8 flex flex-col gap-10">
            {showVideos ? (
              <section className="min-w-0">
                <h2 className="mb-4 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                  {getString("downloads_videos_section")}
                </h2>
                <div className="flow-grid gap-y-8" style={cardGridStyle}>
                  {videoEntries.map((entry) => (
                    <SelectableRow
                      key={entry.key}
                      card
                      selecting={selecting && entry.recordId != null}
                      selected={entry.recordId != null && selectedIds.has(entry.recordId)}
                      onToggle={entry.recordId != null ? () => toggleSelected(entry.recordId!) : undefined}
                    >
                      <VideoCard
                        video={entry.video}
                        onPlay={onPlay}
                        hideChannelAvatar
                        reasonLine={entry.detail}
                        onRemoveDownload={entry.recordId != null ? () => removeWithUndo([entry.recordId!]) : undefined}
                        thumbnailOverlay={entry.progress ? <DownloadProgressOverlay progress={entry.progress} /> : undefined}
                      />
                    </SelectableRow>
                  ))}
                </div>
              </section>
            ) : null}

            {showMusic ? (
              <section className="min-w-0">
                <h2 className="mb-4 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                  {getString("downloads_music_section")}
                </h2>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-2 xl:grid-cols-3">
                  {musicEntries.map((entry, index) => (
                    <SelectableRow
                      key={entry.key}
                      selecting={selecting && entry.recordId != null}
                      selected={entry.recordId != null && selectedIds.has(entry.recordId)}
                      onToggle={entry.recordId != null ? () => toggleSelected(entry.recordId!) : undefined}
                    >
                      <MusicItemCard
                        variant="track-list"
                        item={entry.song}
                        className="bg-surface-container-low pe-3"
                        onPlay={() => void playQueue(musicSongs, index)}
                      />
                    </SelectableRow>
                  ))}
                </div>
              </section>
            ) : null}

            {showTitles ? (
              <TitleDownloadsSections
                movies={titleGroups.movies}
                shows={titleGroups.shows}
                selection={selecting ? { selected: selectedTitles, toggle: toggleTitles } : null}
              />
            ) : null}

            {showPlaylists ? (
              <section className="min-w-0">
                <h2 className="mb-4 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                  {getString("downloads_playlists_section")}
                </h2>
                <div className="flow-grid gap-y-8" style={cardGridStyle}>
                  {playlistEntries.map((entry) => (
                    <DownloadCollectionCard
                      key={`collection-${entry.record.id}`}
                      collection={entry.record}
                      progress={entry.progress}
                      onOpen={() => openCollection("playlist", entry.record.collectionId)}
                      onDelete={() => void removeCollections([entry.record.id])}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {showAlbums ? (
              <section className="min-w-0">
                <h2 className="mb-4 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                  {getString("downloads_albums_section")}
                </h2>
                <div className="flow-grid gap-y-8" style={collectionGridStyle}>
                  {albumEntries.map((entry) => (
                    <DownloadCollectionCard
                      key={`collection-${entry.record.id}`}
                      collection={entry.record}
                      progress={entry.progress}
                      onOpen={() => openCollection("album", entry.record.collectionId)}
                      onDelete={() => void removeCollections([entry.record.id])}
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </div>

      {showClearConfirm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-chrome-black/75 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-outline-soft bg-surface-container p-6">
            <h3 className="text-lg font-bold text-chrome-neutral-100">
              {getString("downloads_clear_confirm_title")}
            </h3>
            <p className="text-sm leading-relaxed text-chrome-neutral-400">
              {getString("downloads_clear_confirm_body")}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowClearConfirm(false)}>
                {getString("cancel")}
              </Button>
              <Button type="button" variant="destructive" size="sm" onClick={() => void handleClearAll()}>
                {getString("clear")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default Downloads;
