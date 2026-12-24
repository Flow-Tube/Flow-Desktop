import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";

import { addWatchRecord } from "../lib/api/db";
import { shouldRecordWatchHistory } from "../lib/deepFlow";
import { seekToTime } from "../lib/playerSeek";
import { isMusicVideo } from "../lib/utils";
import { clearLocalWatchProgress, readSavedWatchProgress, saveLocalWatchProgress } from "../lib/useVideoStream";
import { noteWatchLaterFinished, noteWatchLaterProgress } from "../lib/watchLaterCleanup";
import type { VideoSummary } from "../types/video";
import { useMusicPlayerStore } from "./useMusicPlayerStore";
import { usePlayerStore } from "./usePlayerStore";

export interface ResolvedVideoTarget {
  videoId: string;
  title: string;
  channelName: string;
  channelId: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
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
  isPlaying: boolean;
  isLoading: boolean;
  time: number;
  duration: number;
  rate: number;
  error: string | null;

  playVideoAudioOnly: (target: ResolvedVideoTarget, options?: PlayOptions) => Promise<void>;
  playQueueAudioOnly: (queue: ResolvedVideoTarget[], index: number, options?: PlayOptions) => Promise<void>;
  next: () => void;
  previous: () => void;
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

let lastProgressSaveAt = 0;

/** An answer the player gave just before a pause or play must not undo it. */
const STEERED_MS = 2000;
let steeredAt = 0;

/** Keeps the place in the video, as the video player does, so either of them can go on from it. */
function saveProgress(video: ResolvedVideoTarget, time: number, duration: number) {
  if (time <= 0 || !shouldRecordWatchHistory()) return;
  lastProgressSaveAt = Date.now();
  saveLocalWatchProgress(video.videoId, time, duration);
  noteWatchLaterProgress(video.videoId, time, duration);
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
    },
    { progress: true },
  ).catch((error) => console.warn("Failed to save the listening progress", error));
}

/** Counts opens and closes: what comes back for an older one is dropped. */
let request = 0;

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
    const mine = ++request;
    stopPolling();
    const startSeconds = Math.max(
      0,
      options.startSeconds ?? readSavedWatchProgress(target.videoId, target.durationSeconds ?? 0),
    );
    const rate = options.rate ?? get().rate;

    // Only one source may be heard.
    const music = useMusicPlayerStore.getState();
    if (music.isPlaying) music.pause();
    const player = usePlayerStore.getState();
    if (player.isPlaying) player.setIsPlaying(false);

    set({
      video: target,
      queueIndex: index,
      isLoading: true,
      isPlaying: false,
      time: startSeconds,
      duration: target.durationSeconds ?? 0,
      rate,
      error: null,
    });

    try {
      const session = await invoke<{ durationSeconds: number | null }>("ios_carplay_audio_only_open", {
        videoId: target.videoId,
        startSeconds,
        rate,
        title: target.title,
        artist: target.channelName,
        artworkUrl: target.thumbnailUrl,
        canNext: index < get().queue.length - 1,
        canPrev: index > 0,
      });
      if (mine !== request) return;
      set({
        isLoading: false,
        isPlaying: true,
        duration: session.durationSeconds ?? target.durationSeconds ?? 0,
      });
      startPolling(get()._syncFromNative);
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
  };

  const openFromControls = (index: number, options?: PlayOptions) => {
    saveCurrent();
    void open(index, options).catch((error) => console.warn("Failed to open the next video", error));
  };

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
    isPlaying: false,
    isLoading: false,
    time: 0,
    duration: 0,
    rate: 1,
    error: null,

    playVideoAudioOnly: (target, options) => get().playQueueAudioOnly([target], 0, options),

    playQueueAudioOnly: (queue, index, options) => {
      saveCurrent();
      set({ queue });
      return open(index, options);
    },

    next: () => {
      const { queue, queueIndex } = get();
      if (queueIndex < queue.length - 1) openFromControls(queueIndex + 1);
    },

    previous: () => {
      const { queueIndex, time } = get();
      if (queueIndex > 0 && time < PREVIOUS_RESTART_SECONDS) openFromControls(queueIndex - 1);
      else get().seek(0);
    },

    playLatestFromChannel: (channelQuery, channelId = null) =>
      resolveAndPlay("ios_carplay_resolve_channel_latest", { channelQuery, channelId }),

    playSearchAudioOnly: (query) => resolveAndPlay("ios_carplay_resolve_video_search", { query }),

    switchCurrentVideoToAudioOnly: async () => {
      const player = usePlayerStore.getState();
      const current = player.currentVideo;
      if (!current) return false;
      const queued = player.queue[player.currentIndex]?.id === current.id;
      const queue = (queued ? player.queue : [current]).map(toVideoTarget);
      const index = queued ? player.currentIndex : 0;
      const options = { startSeconds: player.currentTime || 0, rate: player.playbackRate || 1 };
      // The floating player has nothing left to show; a video page keeps its paused player.
      if (player.videoPlayerMode === "pip") player.dismissVideoPlayer();
      await get().playQueueAudioOnly(queue, index, options);
      return true;
    },

    returnToVideo: () => {
      const { video, queue, queueIndex, time, rate } = get();
      if (!video) return;
      get().stop();
      const player = usePlayerStore.getState();
      // Its page is still open with the player on it.
      if (player.currentVideo?.id === video.videoId) {
        seekToTime(time);
        player.setIsPlaying(true);
        return;
      }
      const pageOpen = player.currentVideo !== null && player.videoPlayerMode === "watch";
      player.setQueue(queue.map(toVideoSummary), queueIndex);
      player.setPipHandoff(video.videoId, time, true, rate);
      if (!pageOpen) player.enterVideoPip("manual");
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
      // It ended or failed, so there is no player left to go on with.
      if (pollTimer === null) {
        void open(queueIndex, { startSeconds: time }).catch((error) => console.warn("Failed to open the video again", error));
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
      const wasActive = get().video !== null || get().isPlaying || get().isLoading;
      stopPolling();
      saveCurrent();
      request += 1;
      set({ video: null, queue: [], queueIndex: -1, isPlaying: false, isLoading: false, time: 0, duration: 0, error: null });
      if (wasActive) {
        void invoke("ios_carplay_audio_only_close").catch(() => {});
      }
    },

    _syncFromNative: (state) => {
      set((prev) => ({
        // Buffering is not a pause.
        isPlaying: Date.now() - steeredAt < STEERED_MS ? prev.isPlaying : state.playing || state.waiting,
        time: state.time,
        duration: state.duration > 0 ? state.duration : prev.duration,
        rate: state.rate > 0 ? state.rate : prev.rate,
        error: state.error ?? prev.error,
      }));
      if (state.playing && Date.now() - lastProgressSaveAt >= PROGRESS_SAVE_MS) saveCurrent();
    },

    _setPlayingFromNative: (playing) => {
      steeredAt = Date.now();
      set({ isPlaying: playing });
    },

    _onEndedFromNative: () => {
      if (get().isLoading) return;
      stopPolling();
      const { video, duration, queue, queueIndex } = get();
      if (video) {
        saveProgress(video, duration, duration);
        clearLocalWatchProgress(video.videoId);
        noteWatchLaterFinished(video.videoId);
      }
      set({ isPlaying: false, time: 0 });
      // The app stays awake in the background until the next one plays or there is none.
      const rest = () =>
        invoke("ios_carplay_command_handled", { id: "", playing: get().isPlaying }).catch(() => {});
      if (queueIndex < queue.length - 1) {
        void open(queueIndex + 1)
          .catch((error) => console.warn("Failed to open the next video", error))
          .finally(rest);
      } else {
        void rest();
      }
    },

    _onFailedFromNative: (error) => {
      if (get().isLoading) return;
      stopPolling();
      set({ isPlaying: false, isLoading: false, error });
    },
  };
});
