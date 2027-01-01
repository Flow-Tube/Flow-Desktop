import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from "react";
import { NavigationType, useParams, useNavigate } from "react-router-dom";
import { findWatchPage, usePlayerStore } from "../store/usePlayerStore";
import { isLocalMediaId } from "../lib/localMediaId";
import { LocalWatchMetadata } from "../components/localMedia/LocalWatchMetadata";
import { useFeedHiddenFilter } from "../store/useFeedActionsStore";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { setSettingValue, useAppSettingsStore } from "../store/useAppSettingsStore";
import { firstPlaylistPage, loadRemainingPlaylistVideos } from "../lib/playlistPages";
import { queueLaterPages } from "../lib/playlistQueue";
import { getReturnYouTubeDislike, getDeArrowOverride } from "../lib/api/foss";
import { useDownloadedVideoRecord, downloadRecordToVideo } from "../lib/useDownloads";
import { useWatchVideoDetails } from "../lib/useWatchVideoDetails";
import { usePlaybackSettled } from "../lib/usePlaybackSettled";
import { useRelatedLane } from "../lib/useRelatedLane";
import { useUnseenFilter } from "../lib/useUnseenFilter";
import { autoplayCandidates, relatedItemToVideoSummary } from "../lib/relatedLane";
import { decideWatchRouteSync } from "../lib/watchRouteSync";
import { WatchNote } from "../components/note/WatchNote";
import {
  WatchLayout,
  WatchMetadata,
  DescriptionCard,
  RelatedVideos,
  WatchPageSkeleton,
  WatchErrorState,
} from "../components/watch";
import { WatchPlayerSlot } from "../components/watch/WatchPlayerSlot";
import { WatchSidePanels } from "../components/watch/WatchSidePanels";
import type { RelatedContentItem, VideoSummary } from "../types/video";
import { configuredProxyUrl } from "../lib/settings/appProxy";
import { SETTINGS } from "../lib/settings/schema";
import { isTitleTrailer } from "../lib/titles/trailerOrigin";
import { useTabsStore } from "../store/useTabsStore";
import { isPrivatePlay, startPlay, useIsPrivatePlay } from "../store/usePrivatePlayStore";

const CommentsSection = lazy(() => import("../components/watch/CommentsSection"));

export function Watch() {
  const { videoId } = useParams<{ videoId: string }>();
  const navigate = useNavigate();

  const { loadSettings } = useSettingsStore();

  const currentVideo = usePlayerStore((s) => s.currentVideo);
  const settingsLoaded = useAppSettingsStore((s) => s.loaded);
  const setQueue = usePlayerStore((s) => s.setQueue);
  const enrichCurrentVideo = usePlayerStore((s) => s.enrichCurrentVideo);
  const playQueueItem = usePlayerStore((s) => s.playQueueItem);
  const dearrowData = usePlayerStore((s) => s.dearrowData);
  const rydData = usePlayerStore((s) => s.rydData);
  const setDearrowData = usePlayerStore((s) => s.setDearrowData);
  const setRydData = usePlayerStore((s) => s.setRydData);
  const setAutoplayCandidates = usePlayerStore((s) => s.setAutoplayCandidates);
  const addToQueue = usePlayerStore((s) => s.addToQueue);

  const { loadSubscriptions } = useSubscriptionStore();
  const commentsEnabled = useAppSettingsStore((state) => state.values[SETTINGS.COMMENTS_ENABLED] !== "false");
  const relatedVideosEnabled = useAppSettingsStore((state) => state.values[SETTINGS.SHOW_RELATED_VIDEOS] !== "false");
  const liveChatEnabled = useAppSettingsStore((state) => state.values[SETTINGS.LIVE_CHAT_ENABLED] !== "false");
  const tabsLayout = useAppSettingsStore((state) => state.values[SETTINGS.WATCH_LAYOUT] === "tabs");
  const hideSeenVideos = useAppSettingsStore((state) => state.values[SETTINGS.HIDE_SEEN_VIDEOS] === "true");

  const [pageError, setPageError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const offlineRecord = useDownloadedVideoRecord(videoId);
  const playbackSettled = usePlaybackSettled(videoId);
  const isLocalFile = isLocalMediaId(videoId);
  const videoDetails = useWatchVideoDetails(videoId, playbackSettled && !offlineRecord && !isLocalFile, retryNonce, offlineRecord);
  const relatedLane = useRelatedLane(
    videoId,
    relatedVideosEnabled && !offlineRecord && !isLocalFile,
    playbackSettled,
    retryNonce,
  );
  useEffect(() => {
    loadSubscriptions();
  }, [loadSubscriptions]);

  const syncedRouteRef = useRef<{ videoId: string | undefined; retryNonce: number } | null>(null);
  useEffect(() => {
    if (!settingsLoaded) return;
    const synced = syncedRouteRef.current;
    syncedRouteRef.current = { videoId, retryNonce };
    const action = decideWatchRouteSync({
      routeVideoId: videoId,
      currentVideoId: currentVideo?.id ?? null,
      routeChanged: synced === null || synced.videoId !== videoId,
      retryRequested: synced !== null && synced.retryNonce !== retryNonce,
      queuedIndex: usePlayerStore.getState().queue.findIndex((item) => item.id === videoId),
      hasOfflineRecord: !!offlineRecord,
    });

    // Back, Forward and switching tabs return to a video; anything else starts it anew.
    const returning = useTabsStore.getState().action === NavigationType.Pop;
    const start = (video: VideoSummary) =>
      startPlay("video", returning && isPrivatePlay("video", video.id), () => setQueue([video], 0));
    if (action.kind === "play-queued") {
      playQueueItem(action.index);
    } else if (action.kind === "play-offline" && offlineRecord) {
      setPageError(null);
      start(downloadRecordToVideo(offlineRecord));
    } else if (action.kind === "play-stub" && videoId) {
      // A cold open — a deep link, a reload, a notification — knows the id and
      // nothing else. Playback needs only the id, so the player is handed a stub
      // and starts resolving immediately; the title and channel are filled in from
      // the details request below once it answers. The old order made every cold
      // open pay for metadata before the first byte.
      setPageError(null);
      start({ id: videoId, title: "", channelName: "" });
    }
  }, [videoId, currentVideo, playQueueItem, setQueue, retryNonce, offlineRecord, settingsLoaded]);

  // Fills in the stub a cold open started with. Details are fetched once, by the
  // effect below, so this never costs a request of its own.
  useEffect(() => {
    if (!videoId || !videoDetails || videoDetails.id !== videoId) return;
    if (!currentVideo || currentVideo.id !== videoId || currentVideo.title) return;
    enrichCurrentVideo(videoId, {
      title: videoDetails.title,
      channelName: videoDetails.channelName,
      thumbnailUrl: videoDetails.thumbnailUrl,
      durationSeconds: videoDetails.durationSeconds,
      channelId: videoDetails.channelId,
    });
  }, [videoId, videoDetails, currentVideo, enrichCurrentVideo]);

  // Keep currentVideo.isLive authoritative from details (a list stub may lack it);
  // Discord Rich Presence reads it to choose the live activity.
  useEffect(() => {
    if (!videoId || !videoDetails || videoDetails.id !== videoId) return;
    if (!currentVideo || currentVideo.id !== videoId) return;
    if ((currentVideo.isLive ?? false) === (videoDetails.isLive ?? false)) return;
    enrichCurrentVideo(videoId, { isLive: videoDetails.isLive ?? false });
  }, [videoId, videoDetails, currentVideo, enrichCurrentVideo]);

  // Page furniture, not playback: it waits until playback has actually started
  // rather than compete with the first media buffer.
  useEffect(() => {
    if (!videoId || !playbackSettled || offlineRecord || isLocalFile) return;
    let cancelled = false;

    const loadReactionMetadata = async () => {
      try {
        await loadSettings();
        const settings = useSettingsStore.getState();
        const { watchPages, setWatchPageCache } = usePlayerStore.getState();
        const known = findWatchPage(watchPages, videoId);
        const loadDearrow = () => (known?.dearrow !== undefined ? known.dearrow : getDeArrowOverride(videoId).catch(() => undefined));
        const loadRyd = () => (known?.ryd !== undefined ? known.ryd : getReturnYouTubeDislike(videoId).catch(() => undefined));
        const [dearrow, ryd] = await Promise.all([
          settings.dearrowEnabled ? loadDearrow() : undefined,
          settings.rytdEnabled ? loadRyd() : undefined,
        ]);
        if (cancelled) return;
        setDearrowData(dearrow ?? null);
        setRydData(ryd ?? null);
        setWatchPageCache(videoId, { dearrow, ryd });
      } catch (e) {
        console.warn("Failed FOSS metadata loading process", e);
      }
    };

    void loadReactionMetadata();
    return () => {
      cancelled = true;
    };
  }, [videoId, playbackSettled, retryNonce, setDearrowData, setRydData, loadSettings, offlineRecord, isLocalFile]);

  const isHidden = useFeedHiddenFilter();
  const relatedVideoIds = useMemo(
    () =>
      relatedLane.items
        .filter((item) => !item.itemType || item.itemType === "video")
        .map((item) => item.videoId || item.id),
    [relatedLane.items],
  );
  const unseen = useUnseenFilter(videoId ?? "", relatedVideoIds, hideSeenVideos);
  // The watch page bypassed the feed block filter, so blocked/suppressed channels resurfaced
  // in related content and autoplay. Filter them here (reactively, so a mid-watch block applies).
  const visibleRelated = useMemo(
    () =>
      relatedLane.items.filter((item) => {
        if (item.itemType && item.itemType !== "video") return true; // keep playlists / mixes
        const id = item.videoId || item.id;
        return (
          unseen.isShown(id) &&
          !isHidden({ id, channelId: item.channelId, channelHandle: item.channelHandle, collaborators: item.collaborators } as VideoSummary)
        );
      }),
    [relatedLane.items, isHidden, unseen],
  );
  const autoplayVideoId = offlineRecord ? null : videoDetails?.autoplayVideoId;
  // A trailer from Movies & TV ends there rather than running on into YouTube's suggestions.
  const trailer = isTitleTrailer(currentVideo);
  const isPrivate = useIsPrivatePlay("video", currentVideo?.id);
  useEffect(() => {
    setAutoplayCandidates(trailer ? [] : autoplayCandidates(visibleRelated, autoplayVideoId));
  }, [visibleRelated, autoplayVideoId, setAutoplayCandidates, trailer]);

  const handleRelatedClick = useCallback(
    async (item: RelatedContentItem) => {
      if (item.itemType === "playlist" || item.itemType === "mix") {
        if (item.playlistId) {
          try {
            const playlist = await firstPlaylistPage(item.playlistId, item.videoId);
            if (playlist.videos.length > 0) {
              const fallbackVideoId = item.videoId || playlist.videos[0]?.id;
              const startIndex = fallbackVideoId
                ? playlist.videos.findIndex((video) => video.id === fallbackVideoId)
                : 0;
              const safeIndex = startIndex >= 0 ? startIndex : 0;
              const startVideo = playlist.videos[safeIndex];
              if (startVideo) {
                const { playlistId } = item;
                const context = { id: playlistId, title: item.title, editable: false, reorderable: false };
                setQueue(playlist.videos, safeIndex, context);
                navigate(`/watch/${startVideo.id}`);
                void queueLaterPages(context, playlist.videos, () =>
                  loadRemainingPlaylistVideos(playlistId, playlist.videos, playlist.nextPageToken),
                );
                return;
              }
            }
          } catch (error) {
            console.warn("Failed to resolve related playlist", error);
          }
        }
        if (item.videoId) {
          setQueue([relatedItemToVideoSummary(item)], 0);
          navigate(`/watch/${item.videoId}`);
        }
        return;
      }

      const targetVideoId = item.videoId || item.id;
      setQueue([relatedItemToVideoSummary(item)], 0);
      navigate(`/watch/${targetVideoId}`);
    },
    [navigate, setQueue],
  );

  const canRetryWithProxy = useAppSettingsStore(
    (state) => state.values[SETTINGS.PROXY_ENABLED] !== "true" && configuredProxyUrl(state.values) !== null,
  );
  const retryWithProxy = useCallback(() => {
    void setSettingValue(SETTINGS.PROXY_ENABLED, "true").finally(() => {
      setPageError(null);
      setRetryNonce((n) => n + 1);
    });
  }, []);

  if (!currentVideo) {
    if (pageError) {
      return (
        <WatchErrorState
          message={pageError}
          onRetryWithProxy={canRetryWithProxy ? retryWithProxy : undefined}
          onGoBack={() => navigate(-1)}
        />
      );
    }
    return <WatchPageSkeleton />;
  }

  if (!videoId) return null;

  const description = isLocalFile ? null : (
    <>
      <WatchNote video={currentVideo} videoData={videoDetails} />
      <DescriptionCard currentVideo={currentVideo} videoData={videoDetails} collapsible={!tabsLayout} />
    </>
  );
  const commentsShown = commentsEnabled && !offlineRecord && !isLocalFile;
  const comments = commentsShown && playbackSettled ? (
    <Suspense fallback={<div className="h-32" />}>
      <CommentsSection videoId={videoId} />
    </Suspense>
  ) : null;
  const related = relatedVideosEnabled && !isLocalFile ? (
    <RelatedVideos
      items={visibleRelated}
      loading={relatedLane.loading || unseen.waiting}
      hasMore={relatedLane.hasMore}
      loadingMore={relatedLane.loadingMore}
      onLoadMore={relatedLane.loadMore}
      onSelect={handleRelatedClick}
      onAddToQueue={addToQueue}
      countSeen={!trailer && !isPrivate}
    />
  ) : null;
  const sidePanels = (
    <WatchSidePanels
      videoId={videoId}
      chat={
        (videoDetails?.isLive || videoDetails?.hasChatReplay) && liveChatEnabled
          ? { isReplay: !videoDetails.isLive }
          : null
      }
      chapters={videoDetails?.chapters || []}
      autoChapters={videoDetails?.autoChapters ?? false}
      commentsAvailable={commentsEnabled && !offlineRecord}
      videoThumbnail={dearrowData?.thumbnailUrl || currentVideo?.thumbnailUrl || videoDetails?.thumbnailUrl || undefined}
      tabs={
        tabsLayout
          ? {
              info: description ?? undefined,
              comments: commentsShown ? comments : undefined,
              related: related ?? undefined,
            }
          : undefined
      }
    />
  );

  return (
    <WatchLayout
      tabs={tabsLayout}
      player={<WatchPlayerSlot />}
      metadata={
        isLocalFile ? (
          <LocalWatchMetadata currentVideo={currentVideo} />
        ) : (
          <WatchMetadata
            currentVideo={currentVideo}
            videoData={videoDetails}
            dearrowData={dearrowData}
            rydData={rydData}
          />
        )
      }
      description={tabsLayout ? null : description}
      comments={tabsLayout ? null : comments}
      sidebar={
        tabsLayout ? sidePanels : (
          <>
            {sidePanels}
            {related}
          </>
        )
      }
    />
  );
}

export default Watch;
