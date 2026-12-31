import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";

import { addWatchRecord } from "../lib/api/db";
import { getRelatedVideos, getVideoDetails } from "../lib/api/youtube";
import { provideAudioOnlyQueue } from "../lib/iosAudioOnlyQueue";
import { clearListeningSegments, loadListeningSegments, sendListeningSegments } from "../lib/iosAudioOnlySponsorBlock";
import { keepPictureInCar } from "../lib/iosCarPlayListening";
import { isListenable, widgetThumbnailUrl } from "../lib/iosListenSources";
import { getActiveShortSession, returnToShortVideo, shortItemToAudioTarget } from "../lib/iosShortsSession";
import { fetchFeedShorts, visibleFetchedShorts } from "../lib/useShortsFeed";
import { seekToTime } from "../lib/playerSeek";
import { autoplayCandidates } from "../lib/relatedLane";
import { SETTINGS } from "../lib/settings/schema";
import { isMusicVideo } from "../lib/utils";
import { sleepTimerTakesEnd } from "../lib/useSleepTimerDriver";
import { clearLocalWatchProgress, readSavedWatchProgress, saveLocalWatchProgress } from "../lib/useVideoStream";
import { noteWatchLaterFinished, noteWatchLaterProgress } from "../lib/watchLaterCleanup";
import type { VideoSummary } from "../types/video";
import { useAppSettingsStore } from "./useAppSettingsStore";
import { cleanChannelId, useFeedActionsStore } from "./useFeedActionsStore";
import { useMusicPlayerStore } from "./useMusicPlayerStore";
import { usePlayerStore } from "./usePlayerStore";
import { isPrivatePlay, notePlayReached, notePlayStarted, recordsPlay, startPlay } from "./usePrivatePlayStore";

export interface ResolvedVideoTarget {
  videoId: string;
  title: string;
  channelName: string;
  channelId: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  isShort?: boolean;
}

export interface AudioOnlyStateSnapshot {
  active: boolean;
  playing: boolean;
  waiting: boolean;
  ready: boolean;
  time: number;
  duration: number;
  rate: number;
  ended: boolean;
  error: string | null;
}

interface PlayOptions {
  /** Where to start; without it, where the video was left. */
  startSeconds?: number;
  rate?: number;
}

interface AudioOnlyVideoStoreState {
  video: ResolvedVideoTarget | null;
  /** What plays one after another; a single video is a queue of one. */
  queue: ResolvedVideoTarget[];
  queueIndex: number;
  /** What autoplay goes on with once the queue is over. */
  upNext: ResolvedVideoTarget | null;
  isPlaying: boolean;
  isLoading: boolean;
  time: number;
  duration: number;
  rate: number;
  error: string | null;

  playVideoAudioOnly: (target: ResolvedVideoTarget, options?: PlayOptions) => Promise<void>;
  playQueueAudioOnly: (queue: ResolvedVideoTarget[], index: number, options?: PlayOptions) => Promise<void>;
  /** Resolves once the next one plays, for a car's button pressed while iOS has the app in the background. */
  next: () => Promise<void>;
  previous: () => Promise<void>;
  playQueueItem: (index: number) => Promise<void>;
  /** Takes a video out of the queue; the one playing stays. */
  removeFromQueue: (videoId: string) => void;
  playLatestFromChannel: (channelQuery: string, channelId?: string | null) => Promise<ResolvedVideoTarget>;
  playSearchAudioOnly: (query: string) => Promise<ResolvedVideoTarget>;
  switchCurrentVideoToAudioOnly: () => Promise<boolean>;
  /** Shows the picture again, from the second the sound is at. */
  returnToVideo: () => void;
  /** Reads the place from the player: iOS suspends this page in the background, not the sound. */
  refresh: () => Promise<void>;
  play: () => void;
  pause: () => void;
  togglePlayPause: () => void;
  seek: (seconds: number) => void;
  setRate: (rate: number) => void;
  stop: () => void;
  _syncFromNative: (state: AudioOnlyStateSnapshot) => void;
  _setPlayingFromNative: (playing: boolean) => void;
  _onEndedFromNative: () => void;
  _onFailedFromNative: (error: string) => void;
}

let pollTimer: ReturnType<typeof setInterval> | null = null;

function stopPolling() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling(sync: (state: AudioOnlyStateSnapshot) => void) {
  stopPolling();
  const timer = setInterval(() => {
    void invoke<AudioOnlyStateSnapshot>("ios_carplay_audio_only_state")
      .then((state) => {
        // An answer about the video before must not land on the one that is opening.
        if (pollTimer !== timer) return;
        // Another native player took over, a Short for instance.
        if (!state.active) {
          useAudioOnlyVideoStore.getState().stop();
          return;
        }
        sync(state);
      })
      .catch(() => {});
  }, 1000);
  pollTimer = timer;
}

const PROGRESS_SAVE_MS = 5000;
/** More failures in a row are the connection's fault, not the videos'. */
const MAX_SKIPPED = 3;
/** A stream that stops again this soon after it was opened anew is broken, not expired. */
const REOPEN_AGAIN_MS = 60_000;
/** How long opening a video waits for its segments and the one after it, which come after the sound. */
const EXTRAS_WAIT_MS = 4000;
/** Below this, Previous goes to the video before; above it, to the start of this one. */
const PREVIOUS_RESTART_SECONDS = 4;

export function toVideoTarget(video: VideoSummary): ResolvedVideoTarget {
  return {
    videoId: video.id,
    title: video.title,
    channelName: video.channelName,
    channelId: video.channelId ?? null,
    thumbnailUrl: video.thumbnailUrl ?? null,
    durationSeconds: video.durationSeconds ?? null,
  };
}

const toVideoSummary = (target: ResolvedVideoTarget): VideoSummary => ({
  id: target.videoId,
  title: target.title,
  channelName: target.channelName,
  channelId: target.channelId,
  thumbnailUrl: target.thumbnailUrl,
  durationSeconds: target.durationSeconds,
});

function errorText(error: unknown): string {
  return typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : String(error);
}

/** A link or autoplay's pick is only an id at first; the car shows a title. */
async function withTitle(target: ResolvedVideoTarget): Promise<ResolvedVideoTarget> {
  const hasRealTitle = Boolean(target.title.trim()) && (!target.isShort || target.title.trim() !== "Short");
  if (hasRealTitle && (!target.isShort || target.channelName.trim().length > 0)) return target;
  const details = await getVideoDetails(target.videoId).catch(() => null);
  if (!details) return target;
  return {
    ...target,
    title: details.title || target.title,
    channelName: details.channelName || target.channelName,
    channelId: details.channelId ?? target.channelId,
    thumbnailUrl: target.thumbnailUrl ?? details.thumbnailUrl ?? null,
    durationSeconds: details.durationSeconds ?? target.durationSeconds,
  };
}

/** The first related video (or next Short) to listen to that is neither queued already nor hidden from the feeds. */
async function findUpNext(current: ResolvedVideoTarget, queue: ResolvedVideoTarget[]): Promise<ResolvedVideoTarget | null> {
  if (useAppSettingsStore.getState().values[SETTINGS.AUTOPLAY_ENABLED] === "false") return null;
  try {
    await useFeedActionsStore.getState().load();
    const queued = new Set(queue.map((item) => item.videoId));
    if (current.isShort) {
      const feed = await fetchFeedShorts(current.videoId);
      const nextShort = visibleFetchedShorts(feed.items).find((item) => !queued.has(item.id));
      return nextShort ? shortItemToAudioTarget(nextShort) : null;
    }
    const { dismissedVideoIds, watchedVideoIds, blockedChannelIds, suppressedChannelIds } = useFeedActionsStore.getState();
    const { items } = await getRelatedVideos(current.videoId);
    const pick = autoplayCandidates(items, null).find((video) => {
      const channelId = cleanChannelId(video.channelId);
      return isListenable(video)
        && !queued.has(video.id)
        && !dismissedVideoIds.has(video.id)
        && !watchedVideoIds.has(video.id)
        && !blockedChannelIds.has(channelId)
        && !suppressedChannelIds.has(channelId);
    });
    return pick ? toVideoTarget(pick) : null;
  } catch (error) {
    console.warn("Failed to find a video to go on with", error);
    return null;
  }
}

let lastProgressSaveAt = 0;

/** An answer the player gave just before a pause or play must not undo it. */
const STEERED_MS = 2000;
let steeredAt = 0;

/** Keeps the place in the video, as the video player does, so either of them can go on from it. */
function saveProgress(video: ResolvedVideoTarget, time: number, duration: number) {
  // A live stream has no length, and no place to go on from.
  if (time <= 0 || duration <= 0 || !recordsPlay("video", video.videoId)) return;
  lastProgressSaveAt = Date.now();
  if (!video.isShort) {
    saveLocalWatchProgress(video.videoId, time, duration);
    noteWatchLaterProgress(video.videoId, time, duration);
  }
  void addWatchRecord(
    {
      videoId: video.videoId,
      title: video.title,
      channelName: video.channelName,
      channelId: video.channelId,
      watchDate: new Date().toISOString(),
      watchDurationSeconds: Math.floor(time),
      totalDurationSeconds: Math.floor(duration),
      isMusic: isMusicVideo(video),
      isShort: Boolean(video.isShort),
    },
    { progress: true },
  ).catch((error) => console.warn("Failed to save the listening progress", error));
}

let reopenedAt = 0;

/** Counts opens and closes: what comes back for an older one is dropped. */
let request = 0;

let returnToWatchHandler: ((videoId: string) => void) | null = null;

/** Registered by `IosCarPlayController` so `returnToVideo()` opens `/watch/:id` instead of PiP. */
export function setReturnToWatchHandler(handler: ((videoId: string) => void) | null): void {
  returnToWatchHandler = handler;
}

/**
 * Headless Audio-Only Video playback store for iOS (CarPlay, Siri, background listening).
 * Uses the native `AVPlayer` in `FlowCarPlayBridge.m` and intentionally stays separate from
 * `useMusicPlayerStore` so non-music YouTube videos never pollute MusicBrain.
 */
export const useAudioOnlyVideoStore = create<AudioOnlyVideoStoreState>((set, get) => {
  const saveCurrent = () => {
    const { video, time, duration } = get();
    if (video) saveProgress(video, time, duration);
  };

  const open = async (index: number, options: PlayOptions = {}, skipped = 0): Promise<void> => {
    const target = get().queue[index];
    if (!target) return;
    // What follows a video played incognito is private as well.
    notePlayReached("video", target.videoId);
    const mine = ++request;
    stopPolling();
    clearListeningSegments();
    const startSeconds = Math.max(
      0,
      options.startSeconds ?? (target.isShort ? 0 : readSavedWatchProgress(target.videoId, target.durationSeconds ?? 0)),
    );
    const rate = options.rate ?? get().rate;

    // Only one source may be heard.
    const music = useMusicPlayerStore.getState();
    if (music.isPlaying) music.pause();
    const player = usePlayerStore.getState();
    if (player.isPlaying) player.setIsPlaying(false);
    const activeShort = getActiveShortSession();
    if (activeShort?.isPlaying) activeShort.pause();

    set({
      video: target,
      queueIndex: index,
      upNext: null,
      isLoading: true,
      isPlaying: false,
      time: startSeconds,
      duration: target.durationSeconds ?? 0,
      rate,
      error: null,
    });

    const segments = loadListeningSegments(target.videoId);
    try {
      const named = await withTitle(target);
      if (mine !== request) return;
      if (named !== target) {
        set(({ queue }) => ({ video: named, queue: queue.map((item) => (item.videoId === named.videoId ? named : item)) }));
      }
      const session = await invoke<{ durationSeconds: number | null }>("ios_carplay_audio_only_open", {
        videoId: named.videoId,
        startSeconds,
        rate,
        title: named.title,
        artist: named.channelName,
        artworkUrl: named.thumbnailUrl ?? widgetThumbnailUrl(named.videoId),
        canNext: index < get().queue.length - 1,
        canPrev: index > 0,
      });
      if (mine !== request) return;
      set({
        isLoading: false,
        isPlaying: true,
        duration: session.durationSeconds ?? named.durationSeconds ?? 0,
      });
      startPolling(get()._syncFromNative);
      // The queue may have grown while the video opened.
      syncNavigation();
    } catch (error) {
      if (mine !== request) return;
      // Nobody can pick another video while driving, so the queue goes on without this one.
      if (index < get().queue.length - 1 && skipped < MAX_SKIPPED) {
        console.warn("Skipping a video that cannot be listened to", target.videoId, error);
        return open(index + 1, {}, skipped + 1);
      }
      set({ isLoading: false, isPlaying: false, error: errorText(error) });
      throw error;
    }

    // In the background the page is only awake until this returns.
    const extras = Promise.all([
      segments.then((loaded) => (mine === request ? sendListeningSegments(loaded) : undefined)),
      prepareUpNext(mine),
    ]);
    await Promise.race([extras, new Promise((resolve) => setTimeout(resolve, EXTRAS_WAIT_MS))]);
  };

  const canGoNext = () => get().queueIndex < get().queue.length - 1 || get().upNext !== null;

  /** The buttons beside Play in the car and on the lock screen. */
  const syncNavigation = () => {
    void invoke("ios_carplay_audio_only_set_navigation", { canNext: canGoNext(), canPrev: get().queueIndex > 0 }).catch(() => {});
  };

  const prepareUpNext = async (mine: number) => {
    const { video, queue, queueIndex } = get();
    if (!video || queueIndex < queue.length - 1) return;
    const upNext = await findUpNext(video, queue);
    if (!upNext || mine !== request) return;
    set({ upNext });
    syncNavigation();
  };

  /** Opens what comes after the current video: the queue, then autoplay's pick. False when nothing does. */
  const advance = async (): Promise<boolean> => {
    const mine = request;
    if (!canGoNext()) await prepareUpNext(mine);
    if (mine !== request) return true;
    const { queue, queueIndex, upNext } = get();
    if (queueIndex >= queue.length - 1) {
      if (!upNext) return false;
      set({ queue: [...queue, upNext], upNext: null });
    }
    await open(queueIndex + 1);
    return true;
  };

  /** It ended or failed: there is no player left to go on with. */
  const isIdle = () => pollTimer === null && !get().isLoading;

  /** The app stays awake in the background until something plays, or this says that nothing will. */
  const rest = () => {
    void invoke("ios_carplay_command_handled", { id: "", playing: get().isPlaying }).catch(() => {});
  };

  const openFromControls = async (opening: () => Promise<unknown>) => {
    saveCurrent();
    await opening().catch((error) => console.warn("Failed to open the next video", error));
  };

  provideAudioOnlyQueue(() =>
    get().video === null
      ? null
      : {
          has: (videoId) => get().queue.some((item) => item.videoId === videoId),
          add: (video, next) => {
            const { queue, queueIndex } = get();
            const at = queue.findIndex((item) => item.videoId === video.id);
            if (at === queueIndex || (at >= 0 && !next)) return "duplicate";
            const rest = queue.filter((_, index) => index !== at);
            const index = at >= 0 && at < queueIndex ? queueIndex - 1 : queueIndex;
            const place = next ? index + 1 : rest.length;
            set({ queue: [...rest.slice(0, place), toVideoTarget(video), ...rest.slice(place)], queueIndex: index });
            if (isIdle()) void openFromControls(() => open(place));
            else syncNavigation();
            return "added";
          },
          remove: get().removeFromQueue,
        },
  );

  /** Finds a video and plays it, showing the wait from the start. */
  const resolveAndPlay = async (command: string, args: Record<string, unknown>) => {
    const mine = ++request;
    set({ isLoading: true, error: null });
    try {
      const target = await invoke<ResolvedVideoTarget>(command, args);
      if (mine === request) await get().playVideoAudioOnly(target);
      return target;
    } catch (error) {
      if (mine === request) set({ isLoading: false, error: errorText(error) });
      throw error;
    }
  };

  return {
    video: null,
    queue: [],
    queueIndex: -1,
    upNext: null,
    isPlaying: false,
    isLoading: false,
    time: 0,
    duration: 0,
    rate: 1,
    error: null,

    playVideoAudioOnly: (target, options) => get().playQueueAudioOnly([target], 0, options),

    playQueueAudioOnly: (queue, index, options) => {
      saveCurrent();
      notePlayStarted("video", queue[index]?.videoId);
      set({ queue });
      return open(index, options);
    },

    next: () => openFromControls(advance),

    previous: async () => {
      // This page was suspended while the sound went on, so its own time can be minutes old.
      await get().refresh();
      const { queueIndex, time } = get();
      if (queueIndex > 0 && time < PREVIOUS_RESTART_SECONDS) await openFromControls(() => open(queueIndex - 1));
      else get().seek(0);
    },

    playQueueItem: (index) =>
      openFromControls(() => {
        // Picking another video is starting it, so it is recorded even after one played incognito.
        if (index !== get().queueIndex) notePlayStarted("video", get().queue[index]?.videoId);
        return open(index);
      }),

    removeFromQueue: (videoId) => {
      const { queue, queueIndex } = get();
      const at = queue.findIndex((item) => item.videoId === videoId);
      if (at < 0 || at === queueIndex) return;
      set({ queue: queue.filter((_, index) => index !== at), queueIndex: at < queueIndex ? queueIndex - 1 : queueIndex });
      void prepareUpNext(request);
      syncNavigation();
    },

    playLatestFromChannel: (channelQuery, channelId = null) =>
      resolveAndPlay("ios_carplay_resolve_channel_latest", { channelQuery, channelId }),

    playSearchAudioOnly: (query) => resolveAndPlay("ios_carplay_resolve_video_search", { query }),

    switchCurrentVideoToAudioOnly: async () => {
      const player = usePlayerStore.getState();
      const current = player.currentVideo;
      if (!current) {
        const shortSession = getActiveShortSession();
        if (shortSession) return shortSession.switchToAudioOnly();
        return false;
      }
      const queued = player.queue[player.currentIndex]?.id === current.id;
      const queue = (queued ? player.queue : [current]).map(toVideoTarget);
      const index = queued ? player.currentIndex : 0;
      // One that has not played yet goes on where it was left another time.
      const options = {
        ...(player.currentTime > 0 ? { startSeconds: player.currentTime } : {}),
        rate: player.playbackRate || 1,
      };
      // The floating player has nothing left to show; a video page keeps its paused player.
      if (player.videoPlayerMode === "pip") player.dismissVideoPlayer();
      await startPlay("video", isPrivatePlay("video", current.id), () => get().playQueueAudioOnly(queue, index, options));
      return true;
    },

    returnToVideo: () => {
      const { video, queue, queueIndex, duration, rate } = get();
      if (!video) return;
      const time = duration > 0 ? get().time : 0;
      get().stop();
      keepPictureInCar(video.videoId);
      if (video.isShort) {
        returnToShortVideo(video.videoId, time, rate);
        return;
      }
      const player = usePlayerStore.getState();
      // Its Watch page is still open with the player on it.
      if (player.currentVideo?.id === video.videoId && player.videoPlayerMode === "watch") {
        if (time > 0) seekToTime(time);
        player.setIsPlaying(true);
        return;
      }
      startPlay("video", isPrivatePlay("video", video.videoId), () => player.setQueue(queue.map(toVideoSummary), queueIndex));
      player.setPipHandoff(video.videoId, time, true, rate);
      player.expandVideoPlayer();
      returnToWatchHandler?.(video.videoId);
    },

    refresh: async () => {
      const mine = request;
      if (pollTimer === null) return;
      const state = await invoke<AudioOnlyStateSnapshot>("ios_carplay_audio_only_state").catch(() => null);
      // Only the place: a pause or play asked for just now may not have reached the player yet.
      if (state?.active && mine === request && pollTimer !== null) set({ time: state.time });
    },

    play: () => {
      const { video, isLoading, queueIndex, time } = get();
      if (!video || isLoading) return;
      if (isIdle()) {
        void open(queueIndex, { startSeconds: time })
          .catch((error) => console.warn("Failed to open the video again", error))
          .finally(rest);
        return;
      }
      const music = useMusicPlayerStore.getState();
      if (music.isPlaying) music.pause();
      const player = usePlayerStore.getState();
      if (player.isPlaying) player.setIsPlaying(false);
      steeredAt = Date.now();
      set({ isPlaying: true });
      void invoke("ios_carplay_audio_only_play").catch(() => {});
    },

    pause: () => {
      if (!get().video) return;
      steeredAt = Date.now();
      set({ isPlaying: false });
      saveCurrent();
      void invoke("ios_carplay_audio_only_pause").catch(() => {});
    },

    togglePlayPause: () => {
      if (get().isPlaying) get().pause();
      else get().play();
    },

    seek: (seconds) => {
      if (!get().video) return;
      const target = Math.max(0, seconds);
      set({ time: target });
      void invoke("ios_carplay_audio_only_seek", { seconds: target }).catch(() => {});
    },

    setRate: (rate) => {
      const clamped = Math.min(4, Math.max(0.25, rate));
      set({ rate: clamped });
      void invoke("ios_carplay_audio_only_set_rate", { rate: clamped }).catch(() => {});
    },

    stop: () => {
      const { video, duration, time } = get();
      const wasActive = video !== null || get().isPlaying || get().isLoading;
      stopPolling();
      saveCurrent();
      if (video && duration > 0 && time > 0 && usePlayerStore.getState().currentVideo?.id === video.videoId) {
        seekToTime(time);
      }
      request += 1;
      set({ video: null, queue: [], queueIndex: -1, upNext: null, isPlaying: false, isLoading: false, time: 0, duration: 0, error: null });
      clearListeningSegments();
      if (wasActive) {
        void invoke("ios_carplay_audio_only_close").catch(() => {});
      }
    },

    _syncFromNative: (state) => {
      if (state.error && !state.playing) {
        get()._onFailedFromNative(state.error);
        return;
      }
      set((prev) => ({
        // Buffering is not a pause.
        isPlaying: Date.now() - steeredAt < STEERED_MS ? prev.isPlaying : state.playing || state.waiting,
        time: state.time,
        duration: state.duration > 0 ? state.duration : prev.duration,
        rate: state.rate > 0 ? state.rate : prev.rate,
      }));
      if (state.playing && Date.now() - lastProgressSaveAt >= PROGRESS_SAVE_MS) saveCurrent();
    },

    _setPlayingFromNative: (playing) => {
      steeredAt = Date.now();
      set({ isPlaying: playing });
      // Started again from the car after it had ended.
      if (playing && get().video && isIdle()) startPolling(get()._syncFromNative);
    },

    _onEndedFromNative: () => {
      if (get().isLoading) return;
      stopPolling();
      const { video, duration } = get();
      if (video) {
        saveProgress(video, duration, duration);
        // Played incognito, the video keeps the place an earlier play left it at.
        if (!isPrivatePlay("video", video.videoId)) {
          clearLocalWatchProgress(video.videoId);
          noteWatchLaterFinished(video.videoId);
        }
      }
      set({ isPlaying: false, time: 0 });
      // "End of video" of the sleep timer was waiting for this.
      if (sleepTimerTakesEnd("video")) {
        rest();
        return;
      }
      void advance()
        .catch((error) => console.warn("Failed to open the next video", error))
        .finally(rest);
    },

    _onFailedFromNative: (error) => {
      if (get().isLoading) return;
      const { video, queue, queueIndex } = get();
      if (!video) return;
      stopPolling();
      set({ isPlaying: false, error });
      const goOn = async () => {
        // The links of a video expire after some hours, a long pause for instance; new ones go on from there.
        if (Date.now() - reopenedAt > REOPEN_AGAIN_MS) {
          reopenedAt = Date.now();
          const mine = request;
          const state = await invoke<AudioOnlyStateSnapshot>("ios_carplay_audio_only_state").catch(() => null);
          await invoke("ios_music_link_failed", { videoId: video.videoId }).catch(() => {});
          if (mine === request) await open(queueIndex, { startSeconds: state?.time || get().time });
        } else if (queueIndex < queue.length - 1) {
          await open(queueIndex + 1);
        }
      };
      void goOn()
        .catch((reason) => console.warn("Failed to go on after the sound stopped", reason))
        .finally(rest);
    },
  };
});
