import { useCallback, useEffect, useRef } from "react";

import { useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";
import type { ShortItem } from "../types/shorts";
import {
  clearActiveShortSession,
  setActiveShortSession,
  shortItemToAudioTarget,
  updateActiveShortSession,
} from "./iosShortsSession";
import {
  SHORT_ROOT_ATTR,
  updateNativeShortLoop,
  updateNativeShortMetadata,
  updateNativeShortNavigation,
} from "./nativePlayer";
import { isNativePlayerActive } from "./nativeVideoFacade";
import { youtubeThumbnailUrl } from "./thumbnails";

export interface UseShortIosSessionOptions {
  short: ShortItem;
  active: boolean;
  title: string;
  channelName: string;
  channelId: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  playbackMode: string;
  canGoNext: boolean;
  canGoPrevious: boolean;
  shortsQueue?: ShortItem[];
  activeIndex?: number;
  onRequestAdvance: () => void;
  onRequestPrevious?: () => void;
}

function activeShortVideo(videoId: string): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>(`[${SHORT_ROOT_ATTR}="${videoId}"] video`);
}

/**
 * Connects the active Short to iOS Now Playing, Lock Screen controls, native AVPlayer metadata,
 * and CarPlay Audio-Only handoff. Safe to mount on every platform (native calls are iOS-gated).
 */
export function useShortIosSession({
  short,
  active,
  title,
  channelName,
  channelId,
  thumbnailUrl,
  durationSeconds,
  playbackMode,
  canGoNext,
  canGoPrevious,
  shortsQueue,
  activeIndex,
  onRequestAdvance,
  onRequestPrevious,
}: UseShortIosSessionOptions) {
  const isAudioOnlyHere = useAudioOnlyVideoStore((state) => state.video?.videoId === short.id);
  const looping = playbackMode === "loop";
  const artworkUrl = thumbnailUrl || youtubeThumbnailUrl(short.id);

  const latestRef = useRef({
    short,
    title,
    channelName,
    channelId,
    artworkUrl,
    durationSeconds,
    looping,
    canGoNext,
    canGoPrevious,
    shortsQueue,
    activeIndex,
    onRequestAdvance,
    onRequestPrevious,
  });
  latestRef.current = {
    short,
    title,
    channelName,
    channelId,
    artworkUrl,
    durationSeconds,
    looping,
    canGoNext,
    canGoPrevious,
    shortsQueue,
    activeIndex,
    onRequestAdvance,
    onRequestPrevious,
  };

  const switchToAudioOnly = useCallback(async (): Promise<boolean> => {
    const latest = latestRef.current;
    const videoEl = activeShortVideo(latest.short.id);
    const currentTime = videoEl && Number.isFinite(videoEl.currentTime) ? videoEl.currentTime : 0;
    const rate = videoEl && Number.isFinite(videoEl.playbackRate) && videoEl.playbackRate > 0 ? videoEl.playbackRate : 1;
    const rawQueue = latest.shortsQueue && latest.shortsQueue.length > 0 ? latest.shortsQueue : [latest.short];
    const resolvedIndex =
      typeof latest.activeIndex === "number" && rawQueue[latest.activeIndex]?.id === latest.short.id
        ? latest.activeIndex
        : Math.max(0, rawQueue.findIndex((item) => item.id === latest.short.id));
    const queue = rawQueue.map((item, idx) =>
      idx === resolvedIndex
        ? shortItemToAudioTarget(item, {
            title: latest.title,
            channelName: latest.channelName,
            channelId: latest.channelId,
            thumbnailUrl: latest.artworkUrl,
            durationSeconds: latest.durationSeconds,
          })
        : shortItemToAudioTarget(item),
    );
    await useAudioOnlyVideoStore.getState().playQueueAudioOnly(queue, resolvedIndex, {
      ...(currentTime > 0 ? { startSeconds: currentTime } : {}),
      rate,
    });
    return true;
  }, []);

  useEffect(() => {
    if (!active) return;
    const id = short.id;
    const latest = latestRef.current;
    const queue = (latest.shortsQueue && latest.shortsQueue.length > 0 ? latest.shortsQueue : [short]).map((item) =>
      item.id === id
        ? shortItemToAudioTarget(item, {
            title: latest.title,
            channelName: latest.channelName,
            channelId: latest.channelId,
            thumbnailUrl: latest.artworkUrl,
            durationSeconds: latest.durationSeconds,
          })
        : shortItemToAudioTarget(item),
    );
    const index =
      typeof latest.activeIndex === "number" && queue[latest.activeIndex]?.videoId === id
        ? latest.activeIndex
        : Math.max(0, queue.findIndex((item) => item.videoId === id));

    setActiveShortSession({
      id,
      title: latest.title,
      channelName: latest.channelName,
      channelId: latest.channelId,
      thumbnailUrl: latest.artworkUrl,
      durationSeconds: latest.durationSeconds ?? 0,
      currentTime: 0,
      playbackRate: 1,
      isPlaying: !isAudioOnlyHere,
      looping: latest.looping,
      canGoNext: latest.canGoNext,
      canGoPrevious: latest.canGoPrevious,
      queue,
      activeIndex: index,
      play: () => {
        const video = activeShortVideo(id);
        if (video) void video.play().catch(() => {});
      },
      pause: () => {
        const video = activeShortVideo(id);
        if (video) video.pause();
      },
      togglePlayPause: () => {
        const video = activeShortVideo(id);
        if (!video) return;
        if (video.paused) void video.play().catch(() => {});
        else video.pause();
      },
      seek: (seconds: number) => {
        window.dispatchEvent(new CustomEvent("flow-player-seek", { detail: { time: Math.max(0, seconds) } }));
      },
      next: () => latestRef.current.onRequestAdvance(),
      previous: () => latestRef.current.onRequestPrevious?.(),
      switchToAudioOnly,
    });

    return () => {
      clearActiveShortSession(id);
    };
  }, [active, isAudioOnlyHere, short, switchToAudioOnly]);

  useEffect(() => {
    if (!active) return;
    updateActiveShortSession(short.id, {
      title,
      channelName,
      channelId,
      thumbnailUrl: artworkUrl,
      ...(durationSeconds && durationSeconds > 0 ? { durationSeconds } : {}),
    });
    updateNativeShortMetadata(short.id, {
      title,
      artist: channelName,
      artworkUrl,
    });
    // Fallback MediaSession metadata when playing via HTML <video> (non-HLS or non-iOS).
    if (!isNativePlayerActive() && typeof navigator !== "undefined" && "mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist: channelName,
          artwork: artworkUrl ? [{ src: artworkUrl }] : [],
        });
      } catch {
        // Ignore unsupported MediaSession environments.
      }
    }
  }, [active, artworkUrl, channelId, channelName, durationSeconds, short.id, title]);

  useEffect(() => {
    if (!active) return;
    updateActiveShortSession(short.id, { canGoNext, canGoPrevious });
    updateNativeShortNavigation(short.id, canGoNext, canGoPrevious);
  }, [active, canGoNext, canGoPrevious, short.id]);

  useEffect(() => {
    if (!active) return;
    updateActiveShortSession(short.id, { looping });
    updateNativeShortLoop(short.id, looping);
  }, [active, looping, short.id]);

  return { isAudioOnlyHere, switchToAudioOnly };
}
