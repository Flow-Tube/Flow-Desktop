import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { platform } from "@tauri-apps/plugin-os";
import { useNavigate } from "react-router-dom";

import { setReturnToWatchHandler, toVideoTarget, useAudioOnlyVideoStore, type ResolvedVideoTarget } from "../store/useAudioOnlyVideoStore";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";
import { useLikesStore } from "../store/useLikesStore";
import { useMusicPlayerStore, warmMusicStream } from "../store/useMusicPlayerStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import { useSleepTimerStore } from "../store/useSleepTimerStore";
import { useUiStore } from "../store/useUiStore";
import { musicAudioEngine } from "./audio/musicAudioEngine";
import { getString } from "./i18n/index";
import { readCarPlayStatus } from "./useCarPlayStatus";
import { countListeningSegment } from "./iosAudioOnlySponsorBlock";
import { isCarPlayConnected, keepPictureInCar, opensAsSound, setCarPlayConnected } from "./iosCarPlayListening";
import {
  getActiveShortSession,
  setReturnToShortHandler,
  subscribeActiveShortSession,
} from "./iosShortsSession";
import { getDailyMixes, getHeavyRotation, getMusicQueue } from "./api/music";
import { localDayKey, orderSongsForDay, readCachedDailyMix, writeCachedDailyMix } from "./musicMixes";
import type { DownloadRecord } from "./api/downloads";
import { seekToTime } from "./playerSeek";
import { watchResumeRewind } from "./resumeRewind";
import { profileStorage } from "./storage/profileStorage";
import { upgradeMusicImageUrl, youtubeThumbnailUrl } from "./thumbnails";
import {
  loadSubscriptionVideos,
  loadUnfinishedVideos,
  loadVideoPicks,
  loadWatchLaterVideos,
  widgetThumbnailUrl,
} from "./iosListenSources";
import { HISTORY_UPDATED_EVENT } from "../store/useHistoryStore";
import type { VideoSummary } from "../types/video";
import type { SongItem } from "../types/music";

const CARPLAY_EVENT = "ios-carplay-event";
/** WidgetKit runs the progress bar by itself; only a jump further than this needs a new snapshot. */
const ELAPSED_TOLERANCE_SECONDS = 3;
const VIDEOS_WIDGET_KIND = "FlowVideosWidget";
const WIDGET_HINT_KEY = "flow_carplay_widget_hint_shown";
const WIDGET_HINT_MS = 8000;

export type WidgetMediaKind = "music" | "video" | "audioVideo" | "none";

export interface WidgetQuickPick {
  id: string;
  action: string;
  title: string;
  subtitle: string | null;
  sfSymbol: string;
}

export interface WidgetChannelSummary {
  id: string;
  name: string;
  handle: string | null;
}

/** Why a button started nothing; the widget has the words, in its own language. */
export type WidgetNotice = "empty" | "failed";

export interface WidgetVideoPick {
  role: "continue" | "latest";
  videoId: string;
  title: string;
  channelName: string;
  progressFraction: number;
  artworkFilename: string | null;
  artworkUrl?: string | null;
}

export interface WidgetSnapshotPayload {
  version: number;
  kind: WidgetMediaKind;
  itemId: string | null;
  title: string;
  subtitle: string;
  album: string | null;
  isPlaying: boolean;
  audioOnly: boolean;
  isLiked: boolean;
  shuffleEnabled: boolean;
  canGoNext: boolean;
  canGoPrevious: boolean;
  elapsedSeconds: number;
  durationSeconds: number;
  updatedAtMs: number;
  artworkFilename: string | null;
  artworkUrl?: string | null;
  quickPicks: WidgetQuickPick[];
  subscribedChannels: WidgetChannelSummary[];
  videoPicks: WidgetVideoPick[];
  playbackRate: number;
  isLoading: boolean;
  notice: WidgetNotice | null;
}

export interface WidgetCommandPayload {
  id: string;
  type: string;
  channelQuery?: string | null;
  channelId?: string | null;
  query?: string | null;
  audioOnly?: boolean | null;
  videoId?: string | null;
  title?: string | null;
  seconds?: number | null;
  createdAtMs?: number;
}

type TransportCommand = "play" | "pause" | "toggle" | "next" | "previous" | "seek";

type NativeCarPlayEvent =
  | { type: "commandsReady" }
  // Its arrival is all it is for: it keeps this page running in the background.
  | { type: "stayAwake" }
  | { type: "remoteCommand"; command: TransportCommand; seconds?: number }
  | { type: "audioRouteLost" }
  | { type: "audioInterruption"; began: boolean; shouldResume: boolean }
  | { type: "audioOnlyStateChanged"; playing: boolean }
  | { type: "audioOnlyEnded" }
  | { type: "audioOnlyFailed"; error?: string }
  /** SponsorBlock skipped or muted a segment. */
  | { type: "audioOnlySegment"; uuid: string }
  | { type: "carPlayChanged"; connected: boolean }
  | { type: "widgetsInstalled"; kinds: string[] };

const DEFAULT_QUICK_PICKS: WidgetQuickPick[] = [
  { id: "daily_mix", action: "playDailyMix", title: "Daily Mix", subtitle: "Flow Music", sfSymbol: "waveform" },
  { id: "likes", action: "playLikedSongs", title: "Favoriten", subtitle: "Gelikte Songs", sfSymbol: "heart.fill" },
  { id: "downloads", action: "playDownloads", title: "Downloads", subtitle: "Offline", sfSymbol: "arrow.down.circle.fill" },
  { id: "resume", action: "resumePlayback", title: "Fortsetzen", subtitle: "Weiterhören", sfSymbol: "play.fill" },
];

function isIosRuntime(): boolean {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
}

export function downloadRecordToSongItem(record: DownloadRecord): SongItem | null {
  const id = record.videoId;
  if (!id) return null;
  let artists: Array<{ name: string; id: string | null }> = [];
  if (record.artistsJson) {
    try {
      const parsed = JSON.parse(record.artistsJson) as unknown;
      if (Array.isArray(parsed)) {
        artists = parsed
          .map((entry) => (typeof entry === "string" ? { name: entry, id: null } : null))
          .filter((a): a is { name: string; id: null } => a !== null && a.name.trim().length > 0);
      }
    } catch {
      // Fall back to `record.author` below.
    }
  }
  if (artists.length === 0 && record.author) {
    artists = [{ name: record.author, id: record.channelId }];
  }
  return {
    id,
    videoId: id,
    title: record.title,
    artists,
    album: record.album ? { name: record.album, id: record.albumId ?? "" } : null,
    duration: record.durationSeconds,
    musicVideoType: null,
    thumbnail: record.coverUrl ?? record.thumbnailUrl ?? "",
    explicit: false,
    playlistId: null,
    params: null,
  };
}

/** Tracks whether WebKit music was actively playing when an iOS AVAudioSession interruption began. */
let musicPlayingBeforeInterruption = false;

/**
 * Handles iOS `AVAudioSessionInterruptionNotification` forwarded from `FlowPlayback.m` for WebKit
 * music playback (native video and audio-only AVPlayer handle interruptions natively). Resumes
 * music automatically when the interruption ends with `shouldResume` (e.g. after Siri, navigation
 * prompts, notifications, or brief phone calls).
 */
export function handleAudioInterruptionForMusic(began: boolean, shouldResume: boolean): void {
  const music = useMusicPlayerStore.getState();
  if (began) {
    const el = musicAudioEngine.getActiveElement();
    musicPlayingBeforeInterruption = Boolean(
      music.currentTrack && (music.isPlaying || (el && !el.paused && !el.ended)),
    );
    return;
  }
  const shouldRestart = musicPlayingBeforeInterruption;
  musicPlayingBeforeInterruption = false;
  if (!shouldResume || !shouldRestart) return;
  if (activeSurface() !== "music" || !music.currentTrack) return;
  if (typeof document !== "undefined" && document.hidden) {
    void invoke("ios_carplay_keep_music_awake", { seconds: 10 }).catch(() => {});
  }
  music.play();
}

export function resetMusicInterruptionState(): void {
  musicPlayingBeforeInterruption = false;
}
/** What was heard last, which decides whom Play belongs to while both a video and a song are paused. */
let lastPlayed: "music" | "video" | null = null;

export function noteLastPlayed(surface: "music" | "video"): void {
  lastPlayed = surface;
}

type ActiveSurface = WidgetMediaKind | "short";

function activeSurface(): ActiveSurface {
  if (useAudioOnlyVideoStore.getState().video) return "audioVideo";
  const shortSession = getActiveShortSession();
  if (shortSession) return "short";
  const music = useMusicPlayerStore.getState();
  const video = usePlayerStore.getState();
  if (!music.currentTrack) return video.currentVideo ? "video" : "none";
  // A song is there from the last launch already; a video only when it was opened in this one.
  if (music.isPlaying || !video.currentVideo || (lastPlayed === "music" && !video.isPlaying)) return "music";
  return "video";
}

type PlaybackSnapshot = Omit<WidgetSnapshotPayload, "videoPicks" | "playbackRate" | "isLoading" | "notice">;

/** Builds the shared `FlowWidgetSnapshot` payload consumed by Swift WidgetKit and Siri queries. */
export function buildWidgetSnapshot(
  nowMs = Date.now(),
  extras: { videoPicks?: WidgetVideoPick[]; notice?: WidgetNotice | null } = {},
): WidgetSnapshotPayload {
  const playback = buildPlaybackSnapshot(nowMs);
  const audioOnly = useAudioOnlyVideoStore.getState();
  const shortSession = getActiveShortSession();
  return {
    ...playback,
    videoPicks: extras.videoPicks ?? [],
    playbackRate:
      playback.kind === "audioVideo" ? audioOnly.rate
      : playback.kind === "video" && shortSession && playback.itemId === shortSession.id ? shortSession.playbackRate
      : playback.kind === "video" ? usePlayerStore.getState().playbackRate
      : musicAudioEngine.getSpeed() || 1,
    isLoading: audioOnly.isLoading,
    notice: extras.notice ?? null,
  };
}

function buildPlaybackSnapshot(nowMs: number): PlaybackSnapshot {
  const audioOnly = useAudioOnlyVideoStore.getState();
  const music = useMusicPlayerStore.getState();
  const video = usePlayerStore.getState();
  const likes = useLikesStore.getState();
  const subscriptions = useSubscriptionStore.getState().subscriptions;

  const seenChannels = new Set<string>();
  const subscribedChannels: WidgetChannelSummary[] = [];
  for (const ch of subscriptions) {
    if (ch.isMusic || !ch.id || seenChannels.has(ch.id)) continue;
    seenChannels.add(ch.id);
    subscribedChannels.push({ id: ch.id, name: ch.name, handle: null });
    if (subscribedChannels.length >= 60) break;
  }

  const surface = activeSurface();
  if (surface === "audioVideo" && audioOnly.video) {
    const v = audioOnly.video;
    return {
      version: 1,
      kind: "audioVideo",
      itemId: v.videoId,
      title: v.title,
      subtitle: v.channelName,
      album: "Flow · Audio Only",
      isPlaying: audioOnly.isPlaying,
      audioOnly: true,
      isLiked: likes.isLikedVideo(v.videoId),
      shuffleEnabled: false,
      canGoNext: audioOnly.queueIndex < audioOnly.queue.length - 1 || audioOnly.upNext !== null,
      canGoPrevious: audioOnly.queueIndex > 0,
      elapsedSeconds: audioOnly.time,
      durationSeconds: audioOnly.duration || (v.durationSeconds ?? 0),
      updatedAtMs: nowMs,
      artworkFilename: null,
      artworkUrl: widgetThumbnailUrl(v.videoId, v.thumbnailUrl),
      quickPicks: DEFAULT_QUICK_PICKS,
      subscribedChannels,
    };
  }

  if (surface === "short") {
    const short = getActiveShortSession();
    if (short) {
      return {
        version: 1,
        kind: "video",
        itemId: short.id,
        title: short.title,
        subtitle: short.channelName,
        album: null,
        isPlaying: short.isPlaying,
        audioOnly: false,
        isLiked: likes.isLikedVideo(short.id),
        shuffleEnabled: false,
        canGoNext: short.canGoNext,
        canGoPrevious: short.canGoPrevious,
        elapsedSeconds: short.currentTime,
        durationSeconds: short.durationSeconds,
        updatedAtMs: nowMs,
        artworkFilename: null,
        artworkUrl: widgetThumbnailUrl(short.id, short.thumbnailUrl),
        quickPicks: DEFAULT_QUICK_PICKS,
        subscribedChannels,
      };
    }
  }

  if (surface === "music" && music.currentTrack) {
    const track = music.currentTrack;
    const trackId = track.videoId ?? track.id;
    const artist = track.artists.map((a) => a.name).join(", ");
    return {
      version: 1,
      kind: "music",
      itemId: trackId,
      title: track.title,
      subtitle: artist || "Flow Music",
      album: track.album?.name ?? null,
      isPlaying: music.isPlaying,
      audioOnly: true,
      isLiked: likes.isLikedSong(track),
      shuffleEnabled: music.isShuffle,
      canGoNext: music.queue.length > 1 || music.radioEnabled || music.radioStationActive,
      canGoPrevious: music.currentIndex > 0 || music.progress > 3,
      elapsedSeconds: musicAudioEngine.getCurrentTime() || music.progress,
      durationSeconds: music.duration || (track.duration ?? 0),
      updatedAtMs: nowMs,
      artworkFilename: null,
      artworkUrl: upgradeMusicImageUrl(track.thumbnail, 512) || track.thumbnail || null,
      quickPicks: DEFAULT_QUICK_PICKS,
      subscribedChannels,
    };
  }

  if (video.currentVideo) {
    const v = video.currentVideo;
    return {
      version: 1,
      kind: "video",
      itemId: v.id,
      title: v.title,
      subtitle: v.channelName,
      album: null,
      // A premiere is meant to play long before there is anything to play.
      isPlaying: video.isPlaying && video.playbackStartedVideoId === v.id,
      audioOnly: false,
      isLiked: likes.isLikedVideo(v.id),
      shuffleEnabled: video.isShuffle,
      canGoNext: video.queue.length > 0 && video.currentIndex >= 0 && video.currentIndex < video.queue.length - 1,
      canGoPrevious: video.queue.length > 0 && video.currentIndex > 0,
      elapsedSeconds: video.currentTime,
      durationSeconds: video.duration || (v.durationSeconds ?? 0),
      updatedAtMs: nowMs,
      artworkFilename: null,
      artworkUrl: widgetThumbnailUrl(v.id, v.thumbnailUrl),
      quickPicks: DEFAULT_QUICK_PICKS,
      subscribedChannels,
    };
  }

  return {
    version: 1,
    kind: "none",
    itemId: null,
    title: "Flow",
    subtitle: "",
    album: null,
    isPlaying: false,
    audioOnly: false,
    isLiked: false,
    shuffleEnabled: music.isShuffle,
    canGoNext: false,
    canGoPrevious: false,
    elapsedSeconds: 0,
    durationSeconds: 0,
    updatedAtMs: nowMs,
    artworkFilename: null,
    artworkUrl: null,
    quickPicks: DEFAULT_QUICK_PICKS,
    subscribedChannels,
  };
}

export interface CommandExecutionDeps {
  openWatchVideo?: (videoId: string) => void;
}

/** The list behind a quick-start button is empty. */
class NothingToPlayError extends Error {}

async function startVideos(videos: VideoSummary[]): Promise<void> {
  if (videos.length === 0) throw new NothingToPlayError();
  await useAudioOnlyVideoStore.getState().playQueueAudioOnly(videos.map(toVideoTarget), 0);
}

function songToAudioOnlyTarget(song: SongItem): ResolvedVideoTarget {
  const videoId = song.videoId ?? song.id;
  const artist = song.artists.map((a) => a.name).filter(Boolean).join(", ");
  return {
    videoId,
    title: song.title,
    channelName: artist || "Flow Music",
    channelId: song.artists[0]?.id ?? null,
    thumbnailUrl: upgradeMusicImageUrl(song.thumbnail, 512) || song.thumbnail || youtubeThumbnailUrl(videoId),
    durationSeconds: song.duration ?? null,
  };
}

/** What is listened to goes on until there is music to replace it. */
const WIDGET_SOUND_FALLBACK_MS = 2_500;

function isAudioElementAudible(el: HTMLAudioElement): boolean {
  return (
    !el.paused &&
    !el.ended &&
    (el.currentTime > 0 || el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA)
  );
}

/**
 * Waits briefly for WebKit's `<audio>` element to actually produce sound after a widget/Siri
 * playback command. On iOS, `HTMLAudioElement.play()` can hang without rejecting when invoked
 * from the background; if no sound begins within `timeoutMs`, returns `"fallback"` so callers
 * can switch to native `AVPlayer` instead of leaving the player spinning silently.
 */
export async function waitForWebMusicAudio(
  playPromise: Promise<void>,
  firstTrackId: string | undefined,
  timeoutMs = WIDGET_SOUND_FALLBACK_MS,
): Promise<"playing" | "fallback" | "cancelled"> {
  const el = musicAudioEngine.getActiveElement();
  if (!el) {
    await playPromise;
    return musicAudioEngine.wasLastPlayBlocked() ? "fallback" : "playing";
  }

  let settled = false;
  let sawTrackActive = false;

  return new Promise<"playing" | "fallback" | "cancelled">((resolve) => {
    let done = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribeStore: (() => void) | null = null;

    const finish = (outcome: "playing" | "fallback" | "cancelled") => {
      if (done) return;
      done = true;
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      unsubscribeStore?.();
      el.removeEventListener("playing", onPlaying);
      el.removeEventListener("timeupdate", onTimeUpdate);
      resolve(outcome);
    };

    const isSameTrack = () => {
      const current = useMusicPlayerStore.getState().currentTrack;
      if (!firstTrackId || !current) return !sawTrackActive;
      const id = current.videoId || current.id;
      return id === firstTrackId;
    };

    const armFallbackTimer = () => {
      if (fallbackTimer !== null || done) return;
      fallbackTimer = setTimeout(() => {
        if (isAudioElementAudible(el)) {
          finish("playing");
        } else if (sawTrackActive && !useMusicPlayerStore.getState().isPlaying && !musicAudioEngine.wasLastPlayBlocked()) {
          finish("cancelled");
        } else {
          finish("fallback");
        }
      }, timeoutMs);
    };

    const checkState = () => {
      if (done) return;
      const state = useMusicPlayerStore.getState();
      if (state.currentTrack && firstTrackId) {
        const id = state.currentTrack.videoId || state.currentTrack.id;
        if (id === firstTrackId) sawTrackActive = true;
      }
      if (!isSameTrack()) {
        finish("cancelled");
        return;
      }
      if (musicAudioEngine.wasLastPlayBlocked()) {
        finish("fallback");
        return;
      }
      if (isAudioElementAudible(el)) {
        finish("playing");
        return;
      }
      if (sawTrackActive && !state.isPlaying && state.loadingStreamId === null) {
        finish("cancelled");
        return;
      }
      // Once the stream URL is resolved (or playQueue returned), start the silence timeout so
      // a hung `el.play()` cannot stall the widget command forever.
      if (settled || (sawTrackActive && state.loadingStreamId === null)) {
        armFallbackTimer();
      }
    };

    const onPlaying = () => finish("playing");
    const onTimeUpdate = () => {
      if (!el.paused && !el.ended && el.currentTime > 0) finish("playing");
    };

    el.addEventListener("playing", onPlaying);
    el.addEventListener("timeupdate", onTimeUpdate);
    unsubscribeStore = useMusicPlayerStore.subscribe(checkState);

    void playPromise.then(
      () => {
        settled = true;
        checkState();
        if (!done) armFallbackTimer();
      },
      () => {
        settled = true;
        finish("fallback");
      },
    );

    checkState();
  });
}

async function startMusic(songs: SongItem[], label: string): Promise<void> {
  if (songs.length === 0) throw new NothingToPlayError();
  useAudioOnlyVideoStore.getState().stop();
  const video = usePlayerStore.getState();
  if (video.isPlaying) video.setIsPlaying(false);

  const ios = isIosRuntime();
  if (ios) {
    // When iOS cold-launches Flow in the background for a Widget/Siri intent and the app has
    // never been active on screen yet, WKWebView's `<audio>.play()` hangs silently. Start
    // straight in native AVPlayer so audio begins immediately.
    const coldBackground = await invoke<boolean>("ios_carplay_is_cold_background").catch(() => false);
    if (coldBackground) {
      await useAudioOnlyVideoStore.getState().playQueueAudioOnly(songs.map(songToAudioOnlyTarget), 0);
      return;
    }
    if (typeof document !== "undefined" && document.querySelector("audio")) {
      // On cold start, wait briefly for GlobalMusicAudio to attach its <audio> elements before loading.
      await musicAudioEngine.whenAttached(1_500);
    }
  }

  const playPromise = useMusicPlayerStore.getState().playQueue(songs, 0, label);
  if (!ios) {
    await playPromise;
    return;
  }

  const firstTrackId = songs[0]?.videoId || songs[0]?.id;
  const outcome = await waitForWebMusicAudio(playPromise, firstTrackId);
  if (outcome === "fallback") {
    // Stop and clear the stuck WebView player so a late-resolving `play()` never double-plays
    // when the user later opens the app, then play immediately via native AVPlayer.
    useMusicPlayerStore.getState().dismiss();
    await useAudioOnlyVideoStore.getState().playQueueAudioOnly(songs.map(songToAudioOnlyTarget), 0);
  }
}

async function startDailyMix(): Promise<void> {
  const today = localDayKey();
  const cached = readCachedDailyMix(today);
  if (cached && cached.songs.length > 0) {
    await startMusic(cached.songs, cached.label);
    return;
  }

  try {
    const mixes = await getDailyMixes(1);
    const firstMix = mixes[0];
    const seedIds = firstMix?.seedTrackIds ?? [];
    if (firstMix && seedIds.length > 0) {
      // Warm the first seed stream concurrently with queue metadata resolution for faster cold start.
      try {
        const firstSeed = seedIds[0];
        if (firstSeed) warmMusicStream(firstSeed);
      } catch {
        // Best-effort warmup; stream resolution still runs in playQueue.
      }
      const page = await getMusicQueue(seedIds.slice(0, 25));
      if (page.items.length > 0) {
        const ordered = orderSongsForDay(page.items, today);
        const label = firstMix.label || "Daily Mix";
        writeCachedDailyMix(label, ordered, today);
        await startMusic(ordered, label);
        return;
      }
    }
  } catch (error) {
    console.warn("[carplay] daily mix expansion failed, falling back to heavy rotation", error);
  }

  const fallback = orderSongsForDay((await getHeavyRotation(20)) ?? [], today);
  if (fallback.length > 0) writeCachedDailyMix("Daily Mix", fallback, today);
  await startMusic(fallback, "Daily Mix");
}

async function startLikedSongs(): Promise<void> {
  const likes = useLikesStore.getState();
  if (!likes.loaded) await likes.load();
  const songs = useLikesStore
    .getState()
    .items.filter((item): item is Extract<typeof item, { kind: "music" }> => item.kind === "music")
    .map((item) => item.song);
  await startMusic(songs, "Favoriten");
}

async function startDownloads(): Promise<void> {
  const library = useDownloadsLibraryStore.getState();
  await library.ensureLoaded();
  const records = useDownloadsLibraryStore.getState().records;

  const audioSongs = records
    .filter((r) => r.mediaKind === "music" || r.mediaKind === "audio")
    .map(downloadRecordToSongItem)
    .filter((s): s is SongItem => s !== null);

  if (audioSongs.length > 0) {
    await startMusic(audioSongs, "Downloads");
    return;
  }

  // Fallback: if only videos are downloaded, listen to those.
  const videos = records
    .filter((r) => r.mediaKind === "video" && r.videoId)
    .map((r) => ({
      videoId: r.videoId as string,
      title: r.title,
      channelName: r.author ?? "",
      channelId: r.channelId,
      thumbnailUrl: r.coverUrl ?? r.thumbnailUrl,
      durationSeconds: r.durationSeconds,
    }));
  if (videos.length === 0) throw new NothingToPlayError();
  await useAudioOnlyVideoStore.getState().playQueueAudioOnly(videos, 0);
}

/** Resolves once what was asked for plays, or could not be. */
async function handleTransport(command: TransportCommand, seconds?: number): Promise<void> {
  const surface = activeSurface();
  const audioOnly = useAudioOnlyVideoStore.getState();
  const music = useMusicPlayerStore.getState();
  const video = usePlayerStore.getState();

  if (surface === "audioVideo") {
    if (command === "play") audioOnly.play();
    else if (command === "pause") audioOnly.pause();
    else if (command === "toggle") audioOnly.togglePlayPause();
    else if (command === "seek" && typeof seconds === "number") audioOnly.seek(seconds);
    else if (command === "next") await audioOnly.next();
    else if (command === "previous") await audioOnly.previous();
    return;
  }

  if (surface === "short") {
    const short = getActiveShortSession();
    if (!short) return;
    if (command === "play") short.play();
    else if (command === "pause") short.pause();
    else if (command === "toggle") short.togglePlayPause();
    else if (command === "seek" && typeof seconds === "number") short.seek(seconds);
    else if (command === "next") short.next();
    else if (command === "previous") short.previous();
    return;
  }

  if (surface === "music") {
    if (command === "play") music.play();
    else if (command === "pause") music.pause();
    else if (command === "toggle") {
      if (music.isPlaying) music.pause();
      else music.play();
    } else if (command === "next") music.next();
    else if (command === "previous") music.previous();
    else if (command === "seek" && typeof seconds === "number") music.seek(seconds);
    return;
  }

  if (surface === "video") {
    if (command === "play") video.setIsPlaying(true);
    else if (command === "pause") video.setIsPlaying(false);
    else if (command === "toggle") video.setIsPlaying(!video.isPlaying);
    else if (command === "next") video.playNext(true);
    else if (command === "previous") video.playPrevious();
    else if (command === "seek" && typeof seconds === "number") seekToTime(seconds);
  }
}

/** The place the stores hold can be minutes old here, so the native players are asked. */
async function currentSeconds(): Promise<number> {
  const surface = activeSurface();
  if (surface === "audioVideo") {
    await useAudioOnlyVideoStore.getState().refresh();
    return useAudioOnlyVideoStore.getState().time;
  }
  if (surface === "short") {
    const state = await invoke<{ time: number } | null>("native_player_state").catch(() => null);
    return state?.time ?? getActiveShortSession()?.currentTime ?? 0;
  }
  if (surface === "video") {
    const state = await invoke<{ time: number } | null>("native_player_state").catch(() => null);
    return state?.time ?? usePlayerStore.getState().currentTime;
  }
  return musicAudioEngine.getCurrentTime() || useMusicPlayerStore.getState().progress;
}

async function skipBy(seconds: number): Promise<void> {
  const now = await currentSeconds();
  await handleTransport("seek", Math.max(0, now + seconds));
}

async function toggleLikeCurrent(): Promise<void> {
  const likes = useLikesStore.getState();
  if (!likes.loaded) await likes.load();
  const surface = activeSurface();
  if (surface === "audioVideo") {
    const v = useAudioOnlyVideoStore.getState().video;
    if (v) {
      await likes.toggleVideo({
        id: v.videoId,
        title: v.title,
        channelName: v.channelName,
        channelId: v.channelId ?? undefined,
        thumbnailUrl: v.thumbnailUrl ?? undefined,
        durationSeconds: v.durationSeconds ?? undefined,
      });
    }
  } else if (surface === "short") {
    const short = getActiveShortSession();
    if (short) {
      await likes.toggleVideo({
        id: short.id,
        title: short.title,
        channelName: short.channelName,
        channelId: short.channelId ?? undefined,
        thumbnailUrl: short.thumbnailUrl ?? undefined,
        durationSeconds: short.durationSeconds || undefined,
      });
    }
  } else if (surface === "music") {
    const track = useMusicPlayerStore.getState().currentTrack;
    if (track) await likes.toggleSong(track);
  } else if (surface === "video") {
    const v = usePlayerStore.getState().currentVideo;
    if (v) await likes.toggleVideo(v);
  }
}

/** Whether the widgets would show something else, or the wrong place in the track. */
export function needsNewSnapshot(last: WidgetSnapshotPayload, next: WidgetSnapshotPayload): boolean {
  const shown = ({ elapsedSeconds: _elapsed, updatedAtMs: _updated, ...rest }: WidgetSnapshotPayload) => JSON.stringify(rest);
  if (shown(last) !== shown(next)) return true;
  const played = last.isPlaying ? ((next.updatedAtMs - last.updatedAtMs) / 1000) * last.playbackRate : 0;
  return Math.abs(last.elapsedSeconds + played - next.elapsedSeconds) > ELAPSED_TOLERANCE_SECONDS;
}

function soundIsComing(): boolean {
  const snapshot = buildWidgetSnapshot();
  return snapshot.isPlaying || snapshot.isLoading;
}

/**
 * Goes on with a video the player opened paused because the car plays it (`opensAsSound`). What cannot be
 * played as sound plays with its picture after all.
 */
export async function listenInCar(videoId: string): Promise<void> {
  const isOpen = () => {
    const { currentVideo, startPausedVideoId } = usePlayerStore.getState();
    return currentVideo?.id === videoId && startPausedVideoId === videoId;
  };
  if (!isOpen() || useAudioOnlyVideoStore.getState().video?.videoId === videoId) return;
  try {
    await useAudioOnlyVideoStore.getState().switchCurrentVideoToAudioOnly();
    return;
  } catch (error) {
    console.warn("Failed to listen to a video in the car", error);
  }
  if (!isOpen()) return;
  keepPictureInCar(videoId);
  useAudioOnlyVideoStore.getState().stop();
  usePlayerStore.getState().setIsPlaying(true);
}

/** Dispatches a single command received from a Widget button or Siri AppIntent. */
export async function executeCarPlayCommand(
  cmd: WidgetCommandPayload,
  deps: CommandExecutionDeps = {},
): Promise<void> {
  switch (cmd.type) {
    case "togglePlayPause":
      await handleTransport("toggle");
      break;
    case "play":
      await handleTransport("play");
      break;
    case "resumePlayback":
      // After a restart nothing is loaded, so it goes on with the last unfinished video.
      if (activeSurface() === "none") await startVideos((await loadUnfinishedVideos()).slice(0, 1));
      else await handleTransport("play");
      break;
    case "pause":
      await handleTransport("pause");
      break;
    case "skipBy":
      if (typeof cmd.seconds === "number") await skipBy(cmd.seconds);
      break;
    case "playSubscriptions":
      await startVideos(await loadSubscriptionVideos());
      break;
    case "playWatchLater":
      await startVideos(await loadWatchLaterVideos());
      break;
    case "listenToVideo":
      if (cmd.videoId) {
        await startVideos([{ id: cmd.videoId, title: cmd.title ?? "", channelName: cmd.channelQuery ?? "", thumbnailUrl: youtubeThumbnailUrl(cmd.videoId) }]);
      }
      break;
    case "nextTrack":
      await handleTransport("next");
      break;
    case "previousTrack":
      await handleTransport("previous");
      break;
    case "toggleShuffle":
      useMusicPlayerStore.getState().toggleShuffle();
      break;
    case "toggleLike":
      await toggleLikeCurrent();
      break;
    case "playDailyMix":
      await startDailyMix();
      break;
    case "playLikedSongs":
      await startLikedSongs();
      break;
    case "playDownloads":
      await startDownloads();
      break;
    case "switchCurrentToAudioOnly":
      await useAudioOnlyVideoStore.getState().switchCurrentVideoToAudioOnly();
      break;
    case "playLatestChannelVideo": {
      const channelQuery = (cmd.channelQuery ?? "").trim();
      if (!channelQuery && !cmd.channelId) break;
      if (cmd.audioOnly === false && deps.openWatchVideo) {
        const target = await invoke<ResolvedVideoTarget>("ios_carplay_resolve_channel_latest", {
          channelQuery,
          channelId: cmd.channelId ?? null,
        });
        deps.openWatchVideo(target.videoId);
      } else {
        await useAudioOnlyVideoStore
          .getState()
          .playLatestFromChannel(channelQuery, cmd.channelId ?? null);
      }
      break;
    }
    case "playSearchVideoAudio": {
      const query = (cmd.query ?? "").trim();
      if (!query) break;
      await useAudioOnlyVideoStore.getState().playSearchAudioOnly(query);
      break;
    }
    default:
      break;
  }
}

/** Mounts once in the main iOS window to bridge CarPlay widgets, Siri AppIntents, and Now Playing. */
export function IosCarPlayController() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!isIosRuntime()) return;

    let disposed = false;
    let lastSnapshot: WidgetSnapshotPayload | null = null;
    // Unknown until they are read once; a snapshot before that would clear the widget's rows.
    let videoPicks: WidgetVideoPick[] | null = null;
    let videosWidgetInUse = false;
    let widgetsInUse: boolean | null = null;
    let notice: WidgetNotice | null = null;
    let draining = Promise.resolve();
    /** A widget started music that cannot be heard yet; the app is kept awake until it can. */
    let awaitingMusic = false;
    let unlisten: (() => void) | null = null;

    const pushSnapshot = async (): Promise<void> => {
      if (disposed || !videoPicks) return;
      const snapshot = buildWidgetSnapshot(Date.now(), { videoPicks, notice });
      if (lastSnapshot && !needsNewSnapshot(lastSnapshot, snapshot)) return;
      lastSnapshot = snapshot;
      await invoke("ios_carplay_write_snapshot", { snapshot }).catch(() => {});
    };

    const refreshVideoPicks = async () => {
      const playingId = buildWidgetSnapshot().itemId;
      try {
        videoPicks = await loadVideoPicks({ playingId, fetch: false });
        void pushSnapshot();
        if (!videosWidgetInUse) return;
        videoPicks = await loadVideoPicks({ playingId, fetch: true });
      } catch (error) {
        console.warn("[carplay] failed to read the videos for the widget", error);
        videoPicks ??= [];
      }
      void pushSnapshot();
    };

    // One after another: the page can hear of the same command twice while it starts.
    const drainCommands = () => {
      draining = draining.then(carryOutCommands);
      return draining;
    };

    const carryOutCommands = async () => {
      if (disposed) return;
      try {
        const commands = await invoke<WidgetCommandPayload[]>("ios_carplay_drain_commands");
        for (const cmd of commands) {
          if (disposed) break;
          try {
            notice = null;
            await executeCarPlayCommand(cmd, {
              openWatchVideo: (videoId) => navigate(`/watch/${videoId}`),
            });
          } catch (error) {
            console.warn("[carplay] failed to carry out", cmd.type, error);
            notice = error instanceof NothingToPlayError ? "empty" : "failed";
          }
          // Right after a skip the player still gives the old place; the store has the new one.
          if (cmd.type !== "skipBy") await useAudioOnlyVideoStore.getState().refresh();
          // WidgetKit draws the widget as soon as the command counts as handled.
          await pushSnapshot();
          await invoke("ios_carplay_command_handled", { id: cmd.id, playing: soundIsComing() }).catch(() => {});
          awaitingMusic = activeSurface() === "music" && soundIsComing();
        }
      } catch (error) {
        console.warn("[carplay] failed to read the queued commands", error);
      }
    };

    /** Once: nothing in the car says that Flow has widgets for it, and only the iPhone's settings add them. */
    const hintAtWidgets = () => {
      if (!isCarPlayConnected() || widgetsInUse !== false || document.visibilityState !== "visible") return;
      if (profileStorage.getItem(WIDGET_HINT_KEY)) return;
      profileStorage.setItem(WIDGET_HINT_KEY, "true");
      useUiStore.getState().showToast({
        message: getString("ios_carplay_hint"),
        durationMs: WIDGET_HINT_MS,
        actions: [{
          label: getString("ios_carplay_hint_action"),
          onSelect: () => navigate("/settings", { state: { page: "carplay" } }),
        }],
      });
    };

    // The car can take over while this page is asleep.
    const readConnection = async () => {
      const status = await readCarPlayStatus().catch(() => null);
      if (disposed || !status) return;
      setCarPlayConnected(status.connected);
      hintAtWidgets();
    };

    // The buttons of the car, the lock screen and headphones. iOS may have this page asleep, so the app is
    // kept awake until the next video or song plays.
    const carryOutRemoteCommand = async (command: TransportCommand, seconds?: number) => {
      await handleTransport(command, seconds);
      void pushSnapshot();
      // A video or Short with its picture opens on its own; nothing says here when it plays.
      const surface = activeSurface();
      if (surface === "video" || surface === "short") return;
      await invoke("ios_carplay_command_handled", { id: "", playing: soundIsComing() }).catch(() => {});
      awaitingMusic = surface === "music" && soundIsComing();
    };

    setReturnToShortHandler((videoId) => navigate(`/shorts/${videoId}`));
    setReturnToWatchHandler((videoId) => navigate(`/watch/${videoId}`));

    void invoke("ios_carplay_init")
      .then(() => {
        void refreshVideoPicks();
        void readConnection();
        return drainCommands();
      })
      .catch(() => {});

    void listen<NativeCarPlayEvent>(CARPLAY_EVENT, ({ payload }) => {
      if (disposed || !payload) return;
      switch (payload.type) {
        case "widgetsInstalled":
          videosWidgetInUse = payload.kinds.includes(VIDEOS_WIDGET_KIND);
          widgetsInUse = payload.kinds.length > 0;
          hintAtWidgets();
          void refreshVideoPicks();
          break;
        case "commandsReady":
          void drainCommands();
          break;
        case "remoteCommand":
          void carryOutRemoteCommand(payload.command, payload.seconds);
          break;
        case "audioRouteLost": {
          resetMusicInterruptionState();
          const music = useMusicPlayerStore.getState();
          if (music.isPlaying) music.pause();
          const video = usePlayerStore.getState();
          if (video.isPlaying) video.setIsPlaying(false);
          const shortSession = getActiveShortSession();
          if (shortSession?.isPlaying) shortSession.pause();
          void pushSnapshot();
          break;
        }
        case "audioInterruption":
          handleAudioInterruptionForMusic(payload.began, payload.shouldResume);
          break;
        case "audioOnlyStateChanged":
          useAudioOnlyVideoStore.getState()._setPlayingFromNative(payload.playing);
          void useAudioOnlyVideoStore.getState().refresh().then(() => pushSnapshot());
          break;
        case "audioOnlySegment": {
          const video = useAudioOnlyVideoStore.getState().video;
          if (video) countListeningSegment(payload.uuid, video);
          break;
        }
        case "carPlayChanged": {
          setCarPlayConnected(payload.connected);
          hintAtWidgets();
          if (payload.connected) {
            const shortSession = getActiveShortSession();
            if (shortSession && opensAsSound(shortSession.id)) {
              void shortSession.switchToAudioOnly().catch((error) =>
                console.warn("[carplay] failed to switch active Short to audio-only", error),
              );
            }
          }
          break;
        }
        case "audioOnlyEnded":
          useAudioOnlyVideoStore.getState()._onEndedFromNative();
          void pushSnapshot();
          break;
        case "audioOnlyFailed":
          useAudioOnlyVideoStore.getState()._onFailedFromNative(payload.error ?? "Audio playback failed");
          void pushSnapshot();
          break;
      }
    }).then((stop) => {
      if (disposed) stop();
      else {
        unlisten = stop;
        void invoke("ios_carplay_request_installed_widgets").catch(() => {});
        void drainCommands();
      }
    });

    const onFocusOrVisible = () => {
      void refreshVideoPicks();
      if (document.visibilityState === "visible") {
        void drainCommands();
        void pushSnapshot();
        void readConnection();
        void invoke("ios_carplay_request_installed_widgets").catch(() => {});
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    const unsubMusic = useMusicPlayerStore.subscribe((state, prev) => {
      if (state.isPlaying && !prev.isPlaying) {
        noteLastPlayed("music");
        useAudioOnlyVideoStore.getState().stop();
      }
      if (awaitingMusic && (!state.isPlaying || (!state.isBuffering && musicAudioEngine.getCurrentTime() > 0.5))) {
        awaitingMusic = false;
        void invoke("ios_carplay_command_handled", { id: "", playing: false }).catch(() => {});
      }
      void pushSnapshot();
    });
    const unsubAudioOnly = useAudioOnlyVideoStore.subscribe((state, prev) => {
      void pushSnapshot();
      if (state.video !== prev.video) void refreshVideoPicks();
    });
    const unsubShort = subscribeActiveShortSession(() => void pushSnapshot());
    const unsubVideo = usePlayerStore.subscribe((state, prev) => {
      if (state.isPlaying && !prev.isPlaying) {
        // A player that is already closed can still report that it plays; nothing does.
        if (state.currentVideo) {
          noteLastPlayed("video");
          useAudioOnlyVideoStore.getState().stop();
        } else {
          state.setIsPlaying(false);
        }
      }
      if (state.currentVideo !== prev.currentVideo) void refreshVideoPicks();
      const opened = state.startPausedVideoId;
      const isNew = opened !== prev.startPausedVideoId || state.queue !== prev.queue || state.currentVideo !== prev.currentVideo;
      // Once whoever opened it is done, which may still put it into the mini player.
      if (opened && isNew && opensAsSound(opened)) queueMicrotask(() => void listenInCar(opened));
      void pushSnapshot();
    });
    const sendSleep = () => {
      const { mode, endsAt } = useSleepTimerStore.getState();
      const seconds = mode === "timer" && endsAt !== null ? (endsAt - Date.now()) / 1000 : null;
      void invoke("ios_carplay_audio_only_set_sleep", { seconds }).catch(() => {});
    };
    const unsubSleep = useSleepTimerStore.subscribe(sendSleep);
    const stopRewind = watchResumeRewind();
    const unsubLikes = useLikesStore.subscribe(() => pushSnapshot());
    const unsubSubs = useSubscriptionStore.subscribe(() => pushSnapshot());
    const onHistory = () => void refreshVideoPicks();
    window.addEventListener(HISTORY_UPDATED_EVENT, onHistory);

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      window.removeEventListener(HISTORY_UPDATED_EVENT, onHistory);
      unsubMusic();
      unsubAudioOnly();
      unsubShort();
      unsubVideo();
      setReturnToShortHandler(null);
      setReturnToWatchHandler(null);
      unsubSleep();
      stopRewind();
      unsubLikes();
      unsubSubs();
    };
  }, [navigate]);

  return null;
}
