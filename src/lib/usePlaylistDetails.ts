import { useCallback, useEffect, useRef, useState } from "react";
import { getPlaylistDetails, getVideoMetadata } from "./api/youtube";
import {
  formatVideoCountText,
  getStoredPlaylistById,
  isProtectedPlaylistId,
  normalizePlaylist,
  PLAYLIST_LIBRARY_UPDATED_EVENT,
  playlistTitleLabel,
  resolvePlaylistTitle,
  updateStoredPlaylistTracks,
  type StoredPlaylist,
} from "./playlistLibrary";
import { getString } from "./i18n/index";
import { appendUniqueVideos, firstPlaylistPage, walkRemainingPlaylistPages } from "./playlistPages";
import {
  applyVideoMetadata,
  ENRICHMENT_CHUNK_DELAY_MS,
  ENRICHMENT_CHUNK_SIZE,
  ENRICHMENT_TRACK_LIMIT,
  needsEnrichment,
} from "./playlistEnrichment";
import { recentlyCheckedIds, rememberChecks } from "./playlistMetadataChecks";
import { downloadRecordToVideo } from "./useDownloads";
import { useDownloadCollectionsLibraryStore } from "../store/useDownloadCollectionsLibraryStore";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";
import type { VideoMetadata, VideoSummary } from "../types/video";

export interface PlaylistDetailsMeta {
  id: string;
  title: string;
  description?: string | null;
  channelName: string;
  viewCountText: string | null;
  videoCount: number;
  videoCountText: string;
  thumbnailUrl: string | null;
  updatedLabel: string;
}

export function usePlaylistDetails(playlistId: string | undefined) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [storedPlaylist, setStoredPlaylist] = useState<StoredPlaylist | null>(null);
  const [meta, setMeta] = useState<PlaylistDetailsMeta | null>(null);
  const [videos, setVideos] = useState<VideoSummary[]>([]);
  // The next page of a playlist read from YouTube; a saved playlist shows its own tracks.
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  // Read from YouTube and every page has arrived, so a count above what arrived means hidden videos.
  const [remoteComplete, setRemoteComplete] = useState(false);
  const pageRead = useRef<ReturnType<typeof getPlaylistDetails> | null>(null);
  const walk = useRef<Promise<VideoSummary[]> | null>(null);
  const playlistLoads = useRef(0);

  const load = useCallback(async () => {
    if (!playlistId) {
      setLoading(false);
      setError(getString("ios_playlist_not_found"));
      return;
    }

    setLoading(true);
    setError(null);
    playlistLoads.current += 1;
    pageRead.current = null;
    walk.current = null;
    setNextPageToken(null);
    setRemoteComplete(false);
    setLoadMoreFailed(false);
    // Cleared so enrichment never pairs the old list with the new playlist.
    setVideos([]);

    try {
      const [stored] = await Promise.all([
        getStoredPlaylistById(playlistId),
        useDownloadCollectionsLibraryStore.getState().ensureLoaded().catch(() => undefined),
        useDownloadsLibraryStore.getState().ensureLoaded().catch(() => undefined),
      ]);
      const normalizedStored = stored ? normalizePlaylist(stored) : null;
      setStoredPlaylist(normalizedStored);

      const downloadedCollection = useDownloadCollectionsLibraryStore
        .getState()
        .records.find((record) => record.kind === "playlist" && record.collectionId === playlistId) ?? null;
      const downloadedVideos: VideoSummary[] = downloadedCollection
        ? useDownloadsLibraryStore
            .getState()
            .records.filter((record) => record.mediaKind === "video" && record.collectionDbId === downloadedCollection.id)
            .map(downloadRecordToVideo)
        : [];

      let remoteVideos: VideoSummary[] = [];
      let remoteTitle: string | null = null;
      let remoteChannel = isProtectedPlaylistId(playlistId) ? "Flow" : "YouTube";
      let remoteDescription: string | null = null;
      let remoteCount: number | null = null;
      let remoteViewCountText: string | null = null;
      let remoteNextPageToken: string | null = null;

      const offlineWithDownload =
        downloadedCollection !== null &&
        downloadedVideos.length > 0 &&
        typeof navigator !== "undefined" &&
        navigator.onLine === false;

      if (!isProtectedPlaylistId(playlistId) && !offlineWithDownload) {
        try {
          const details = await firstPlaylistPage(playlistId);
          remoteVideos = details.videos ?? [];
          remoteTitle = details.title;
          remoteChannel = details.channelName || remoteChannel;
          remoteDescription = details.description ?? null;
          remoteCount = details.videoCount ?? remoteVideos.length;
          remoteViewCountText = details.viewCountText ?? null;
          remoteNextPageToken = details.nextPageToken ?? null;
        } catch (fetchError) {
          console.warn("Failed to fetch remote playlist details", fetchError);
          if (!normalizedStored && !downloadedCollection) {
            throw fetchError;
          }
        }
      }

      const resolvedVideos = normalizedStored?.tracks.length
        ? normalizedStored.tracks
        : remoteVideos.length > 0
        ? remoteVideos
        : downloadedVideos;

      const usesRemote = !normalizedStored?.tracks.length && remoteVideos.length > 0;
      const videoCount = usesRemote && remoteCount
        ? Math.max(remoteCount, resolvedVideos.length)
        : resolvedVideos.length || remoteCount || normalizedStored?.videoCount || downloadedCollection?.totalCount || 0;

      const thumbnailUrl = normalizedStored?.thumbnailUrl
        ?? downloadedCollection?.coverUrl
        ?? downloadedCollection?.thumbnailUrl
        ?? resolvedVideos[0]?.thumbnailUrl
        ?? remoteVideos[0]?.thumbnailUrl
        ?? null;

      const title = resolvePlaylistTitle(
        normalizedStored?.name,
        normalizedStored?.sourceTitle ?? downloadedCollection?.title,
        remoteTitle,
      );

      const updatedAt = normalizedStored?.createdAt ?? downloadedCollection?.createdAt;
      const updatedLabel = normalizedStored?.isProtected
        ? "Built-in playlist"
        : updatedAt
        ? formatUpdatedLabel(updatedAt)
        : "Updated recently";

      setVideos(resolvedVideos);
      setNextPageToken(usesRemote ? remoteNextPageToken : null);
      setRemoteComplete(usesRemote && !remoteNextPageToken);
      const resolvedOwner = !isUnknownOwner(remoteChannel) && remoteChannel !== "YouTube"
        ? remoteChannel
        : downloadedCollection?.author || resolvedVideos[0]?.channelName || remoteChannel;

      setMeta({
        id: playlistId,
        title: playlistTitleLabel(playlistId, title),
        description: normalizedStored?.description ?? remoteDescription,
        channelName: resolvedOwner,
        viewCountText: remoteViewCountText,
        videoCount: videoCount > 0 ? videoCount : resolvedVideos.length,
        videoCountText: formatVideoCountText(
          videoCount > 0 ? videoCount : resolvedVideos.length,
        ),
        thumbnailUrl,
        updatedLabel,
      });
    } catch (loadError) {
      console.error("Failed to load playlist details", loadError);
      setError(getString("ios_playlist_load_failed"));
      setMeta(null);
      setVideos([]);
    } finally {
      setLoading(false);
    }
  }, [playlistId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!playlistId || !nextPageToken || pageRead.current || walk.current) return;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    const read = getPlaylistDetails(playlistId, nextPageToken);
    pageRead.current = read;
    try {
      const page = await read;
      setVideos((current) => appendUniqueVideos(current, page.videos ?? []));
      setNextPageToken(page.nextPageToken ?? null);
      setRemoteComplete(!page.nextPageToken);
    } catch (pageError) {
      console.warn("Failed to load the next playlist page", pageError);
      setLoadMoreFailed(true);
    } finally {
      if (pageRead.current === read) pageRead.current = null;
      setLoadingMore(false);
    }
  }, [playlistId, nextPageToken]);

  /** Every video of the playlist, reading the pages not loaded yet. Rejects if a page can't be read. */
  const loadAllVideos = useCallback((): Promise<VideoSummary[]> => {
    if (walk.current) return walk.current;
    if (!playlistId || !nextPageToken) return Promise.resolve(videos);
    const pending = pageRead.current;
    const startedOn = playlistLoads.current;
    setLoadingMore(true);
    walk.current = (async () => {
      try {
        // A page already being read decides where the walk starts.
        const page = pending ? await pending.catch(() => null) : null;
        const { videos: all, finished } = await walkRemainingPlaylistPages(
          playlistId,
          page ? appendUniqueVideos(videos, page.videos ?? []) : videos,
          page ? page.nextPageToken : nextPageToken,
        );
        if (playlistLoads.current === startedOn) {
          setVideos(all);
          setNextPageToken(null);
          setRemoteComplete(finished);
        }
        return all;
      } finally {
        if (playlistLoads.current === startedOn) walk.current = null;
        setLoadingMore(false);
      }
    })();
    return walk.current;
  }, [playlistId, nextPageToken, videos]);

  /** Shows a saved rename, description or count without reading the playlist again. */
  const applyDetails = useCallback((updated: StoredPlaylist) => {
    setStoredPlaylist(updated);
    setMeta((current) => current && {
      ...current,
      title: updated.name,
      description: updated.description ?? null,
      videoCount: updated.videoCount ?? current.videoCount,
      videoCountText: updated.videoCountText ?? current.videoCountText,
    });
  }, []);

  // Per playlist, since this hook outlives a switch; a pass stops once its playlist leaves the screen.
  // Tracks this visit has dealt with, looked up or skipped, and how many lookups it has made.
  const consideredTracks = useRef(new Set<string>());
  const lookupsThisVisit = useRef(0);
  const enrichmentRunning = useRef<string | null>(null);
  const activePlaylistId = useRef(playlistId);
  const latestVideos = useRef(videos);
  latestVideos.current = videos;
  useEffect(() => {
    activePlaylistId.current = playlistId;
    consideredTracks.current = new Set();
    lookupsThisVisit.current = 0;
    return () => {
      activePlaylistId.current = undefined;
    };
  }, [playlistId]);

  const enrichTracks = useCallback((id: string, tracks: VideoSummary[]) => {
    // The visit's budget: at most ENRICHMENT_TRACK_LIMIT lookups, however many passes it takes.
    const budget = ENRICHMENT_TRACK_LIMIT - lookupsThisVisit.current;
    if (budget <= 0 || enrichmentRunning.current === id) return;
    const candidates = tracks.filter((track) => needsEnrichment(track) && !consideredTracks.current.has(track.id));
    if (candidates.length === 0) return;
    enrichmentRunning.current = id;
    let lookedUp = 0;

    void (async () => {
      try {
        const checked = await recentlyCheckedIds();
        for (const track of candidates) {
          if (checked.has(track.id)) consideredTracks.current.add(track.id);
        }
        const targets = candidates.filter((track) => !checked.has(track.id)).slice(0, budget);
        for (const track of targets) consideredTracks.current.add(track.id);
        lookupsThisVisit.current += targets.length;
        lookedUp = targets.length;

        for (let start = 0; start < targets.length; start += ENRICHMENT_CHUNK_SIZE) {
          if (activePlaylistId.current !== id) return;
          const chunk = targets.slice(start, start + ENRICHMENT_CHUNK_SIZE);
          const refreshed = new Map<string, VideoMetadata>();
          for (const track of chunk) {
            try {
              refreshed.set(track.id, await getVideoMetadata(track.id));
            } catch {
              // Private or removed videos are expected in old playlists.
            }
          }
          if (refreshed.size > 0) {
            setVideos((previous) => applyVideoMetadata(previous, refreshed));
            // Applied to what's stored now, so a reorder or removal meanwhile survives.
            await updateStoredPlaylistTracks(id, (stored) => applyVideoMetadata(stored, refreshed));
          }
          // Failed or still incomplete: leave it alone for a while instead of on every visit.
          const enriched = applyVideoMetadata(chunk, refreshed);
          await rememberChecks(enriched.filter(needsEnrichment).map((track) => track.id));
          await new Promise((resolve) => setTimeout(resolve, ENRICHMENT_CHUNK_DELAY_MS));
        }
      } catch (enrichError) {
        console.warn("Failed to save enriched playlist tracks", enrichError);
      } finally {
        if (enrichmentRunning.current === id) enrichmentRunning.current = null;
      }
      // Pages loaded while the pass ran are looked at now, within what is left of the budget.
      if (lookedUp > 0 && activePlaylistId.current === id) enrichTracks(id, latestVideos.current);
    })();
  }, []);

  useEffect(() => {
    if (playlistId && storedPlaylist?.id === playlistId) enrichTracks(playlistId, videos);
  }, [videos, playlistId, storedPlaylist?.id, enrichTracks]);

  // Watch Later and your own playlists are only what's stored, so adds and removals made elsewhere (a card's
  // Watch Later tile, a sync) show here too. Membership only, so an older read can't undo a reorder made here.
  const followsLibrary = storedPlaylist?.id === playlistId
    && (storedPlaylist?.isProtected || storedPlaylist?.source === "Owned");
  useEffect(() => {
    if (!playlistId || !followsLibrary) return;
    let active = true;
    const follow = () => {
      getStoredPlaylistById(playlistId)
        .then((stored) => {
          if (!active || !stored) return;
          const updated = normalizePlaylist(stored);
          const held = new Set(latestVideos.current.map((video) => video.id));
          if (updated.tracks.length === held.size && updated.tracks.every((track) => held.has(track.id))) return;
          setVideos(updated.tracks);
          setStoredPlaylist(updated);
          setMeta((current) => current && {
            ...current,
            videoCount: updated.tracks.length,
            videoCountText: formatVideoCountText(updated.tracks.length),
          });
        })
        .catch((followError) => console.warn("Failed to follow a playlist change", followError));
    };
    window.addEventListener(PLAYLIST_LIBRARY_UPDATED_EVENT, follow);
    return () => {
      active = false;
      window.removeEventListener(PLAYLIST_LIBRARY_UPDATED_EVENT, follow);
    };
  }, [playlistId, followsLibrary]);

  return {
    loading,
    error,
    storedPlaylist,
    meta,
    videos,
    setVideos,
    reload: load,
    applyDetails,
    hasMore: nextPageToken !== null,
    hidesUnavailable: remoteComplete && meta !== null && meta.videoCount > videos.length,
    loadingMore,
    loadMoreFailed,
    loadMore,
    loadAllVideos,
  };
}

function isUnknownOwner(name: string) {
  return name.trim().toLowerCase() === "unknown owner";
}

function formatUpdatedLabel(isoDate: string) {
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) return "Updated recently";

  const diffMs = Date.now() - timestamp;
  const dayMs = 86_400_000;

  if (diffMs < dayMs) return "Updated today";
  if (diffMs < dayMs * 2) return "Updated yesterday";
  if (diffMs < dayMs * 7) return "Updated this week";

  return `Updated ${new Date(timestamp).toLocaleDateString()}`;
}
