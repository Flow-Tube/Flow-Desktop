import { useCallback, useEffect, useRef, useState } from "react";
import type { Projection } from "./spherical/view";
import { usePlayerStore } from "../store/usePlayerStore";
import { invalidateStreamInfo, resolveStreamInfo } from "./streamResolution";
import { classifyPlayerError } from "./playerError";
import { recordPlayerEvent } from "./playerDiagnostics";
import { getOfflineStream } from "./api/downloads";
import { getLocalCover, getLocalStream } from "./api/localMedia";
import { isLocalMediaId } from "./localMediaId";
import { LOCAL_FORMAT_UNSUPPORTED, localPlaybackError } from "./localMedia/playability";
import { findDownloadedRecord } from "./useDownloads";
import {
  setActiveVideoPlaybackSource,
  useDownloadedVideoPlaybackMode,
} from "./downloadedVideoPlayback";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";
import { addWatchRecord } from "./api/db";
import { isMusicVideo } from "./utils";
import { SETTINGS } from "./settings/schema";
import { filterByPreferredCodec, selectPreferredStreamVariant } from "./settings/playerRuntime";
import { codecRank } from "./codecPreference";
import { recordsPlay } from "../store/usePrivatePlayStore";
import { isTitleTrailer } from "./titles/trailerOrigin";
import { recoveryPosition } from "./playerProgress";
import { recordAutoReResolve, shouldAutoReResolve, type ReResolveHistory } from "./videoRecoveryPolicy";
import { isFinishedPosition, resumeStartSeconds } from "./resumePolicy";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { IS_LINUX_RUNTIME } from "./platform";
import type {
  AudioTrack,
  CaptionTrack,
  StoryboardLevel,
  StreamInfo,
  StreamVariant,
  VideoSummary,
} from "../types/video";
import { profileStorage } from "./storage/profileStorage";

export type SourceMode = "hls" | "dash-native" | "sabr-dash" | "direct" | "unavailable";

const PROGRESS_PREFIX = "flow_watch_progress:";
const getProgressKey = (videoId: string) => `${PROGRESS_PREFIX}${videoId}`;

type SavedWatchProgress = { currentTime: number; duration: number; updatedAt: number };

export const readSavedWatchProgress = (videoId: string, fallbackDuration = 0): number => {
  try {
    const raw = profileStorage.getItem(getProgressKey(videoId));
    if (!raw) return 0;
    const progress = JSON.parse(raw) as SavedWatchProgress;
    const duration = progress.duration || fallbackDuration || 0;
    return resumeStartSeconds(progress.currentTime, duration);
  } catch (error) {
    console.warn("Failed to read saved watch progress", error);
    return 0;
  }
};

export const saveLocalWatchProgress = (videoId: string, currentTime: number, duration: number) => {
  if (!Number.isFinite(currentTime) || currentTime < 0) return;
  try {
    if (isFinishedPosition(currentTime, duration)) {
      profileStorage.removeItem(getProgressKey(videoId));
      return;
    }
    profileStorage.setItem(
      getProgressKey(videoId),
      JSON.stringify({ currentTime, duration, updatedAt: Date.now() } satisfies SavedWatchProgress),
    );
  } catch (error) {
    console.warn("Failed to save watch progress", error);
  }
};

/** Where a library file picks up: nowhere near its very start or end. Mirrors saved progress. */
const localResumeSeconds = (positionSeconds: number, durationSeconds: number): number => {
  if (positionSeconds < 5) return 0;
  return durationSeconds > 0 && positionSeconds >= Math.max(0, durationSeconds - 12) ? 0 : positionSeconds;
};

export const clearLocalWatchProgress = (videoId: string) => {
  try {
    profileStorage.removeItem(getProgressKey(videoId));
  } catch (error) {
    console.warn("Failed to clear watch progress", error);
  }
};

/** Start videos paused armed this video when it was picked; playing it here would clear that. */
const opensPaused = (videoId: string) => usePlayerStore.getState().startPausedVideoId === videoId;

/**
 * Where playback should pick up, and whether it should be running when it does.
 * A handoff between the main window and the pop-out player wins over saved
 * progress: it is exact, it carries the paused state the user chose, and it
 * survives Deep Flow, which suppresses the saved-progress write entirely.
 */
const resolveHandoff = (video: VideoSummary, isLive: boolean) => {
  const handoff = usePlayerStore.getState().consumePipHandoff(video.id);
  if (handoff) {
    return { resumeTime: isLive ? 0 : handoff.positionSeconds, playing: handoff.playing };
  }
  // A video the queue moved to starts from the top; only one the viewer picked resumes. A reload of
  // one already playing, after a quality change say, keeps its place.
  const { queueAdvanceVideoId, playbackStartedVideoId } = usePlayerStore.getState();
  const reachedByQueue = queueAdvanceVideoId === video.id && playbackStartedVideoId !== video.id;
  return {
    resumeTime: isLive || reachedByQueue ? 0 : readSavedWatchProgress(video.id, video.durationSeconds ?? 0),
    playing: !opensPaused(video.id),
  };
};

const selectVariantByBandwidth = (
  variants: StreamVariant[],
  canUseAdaptive: boolean,
  preferredCodec: string,
): StreamVariant | null => {
  const connection =
    (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
  const downlink = connection && typeof connection.downlink === "number" ? connection.downlink : 10;

  let targetHeight = 240;
  if (downlink > 25) targetHeight = 2160;
  else if (downlink > 15) targetHeight = 1440;
  else if (downlink > 8) targetHeight = 1080;
  else if (downlink > 4) targetHeight = 720;
  else if (downlink > 2) targetHeight = 480;
  else if (downlink > 0.8) targetHeight = 360;

  const playable = filterByPreferredCodec(
    variants.filter((v) => v.isPlayable && (v.hasAudio || canUseAdaptive)),
    preferredCodec,
  );
  if (playable.length === 0) return null;

  return (
    [...playable].sort(
      (a, b) =>
        Math.abs((a.height || 0) - targetHeight) - Math.abs((b.height || 0) - targetHeight) ||
        codecRank(a.mimeType) - codecRank(b.mimeType),
    )[0] ?? null
  );
};

const browserSupportsDash = (info: StreamInfo) =>
  typeof MediaSource !== "undefined" &&
  typeof MediaSource.isTypeSupported === "function" &&
  info.variants.some((variant) => !!variant.mimeType && MediaSource.isTypeSupported(variant.mimeType)) &&
  info.audioTracks.some((track) => !!track.mimeType && MediaSource.isTypeSupported(track.mimeType));

/**
 * The order sources are tried in. On Linux, HLS comes before the direct files: WebKitGTK
 * downloads a whole fragmented MP4 before it reports any metadata, so a long video sat on
 * a black picture for the full 30 second timeout there before HLS was tried (#935).
 */
export const computeAvailableSourceModes = (info: StreamInfo, isLinux = IS_LINUX_RUNTIME): SourceMode[] => {
  const modes: SourceMode[] = [];
  const isLive = !!info.isLive;

  if (isLive && info.hlsManifestUrl) modes.push("hls");
  if (info.dashManifestUrl && browserSupportsDash(info)) modes.push("dash-native");
  if (isLinux && info.hlsManifestUrl && !modes.includes("hls")) modes.push("hls");
  if (!isLive) {
    const canUseAdaptive = (info.audioTracks || []).some((track) => !!track.localUrl);
    const hasDirect =
      (info.variants || []).some((v) => v.isPlayable && (v.hasAudio || canUseAdaptive)) || !!info.localUrl;
    // A SABR session's links answer byte ranges as the player reaches them, so only the manifest
    // can play them: a plain media element asks for the whole file.
    if (info.sabr?.available && info.sabr?.manifestUrl) modes.push("sabr-dash");
    else if (hasDirect) modes.push("direct");
  }
  if (info.hlsManifestUrl && !modes.includes("hls")) modes.push("hls");
  if (isLive && info.dashManifestUrl && !modes.includes("dash-native")) modes.push("dash-native");
  return modes;
};

const pickDirectVariantUrl = (info: StreamInfo, qualityId: string, preferredCodec: string): string | null => {
  const canUseAdaptive = (info.audioTracks || []).some((track) => !!track.localUrl);
  let chosen: StreamVariant | null = null;
  if (!qualityId || qualityId === "auto") {
    chosen = selectVariantByBandwidth(info.variants || [], canUseAdaptive, preferredCodec);
  } else {
    chosen = info.variants?.find((v) => v.id === qualityId) || null;
  }
  if (!chosen) {
    chosen =
      info.variants?.find((v) => v.isDefault && v.isPlayable && (v.hasAudio || canUseAdaptive)) ||
      info.variants?.find((v) => v.isPlayable && (v.hasAudio || canUseAdaptive)) ||
      null;
  }
  return chosen?.localUrl || info.localUrl || null;
};

/** Fresh links walk the whole client ladder; past this the retry reports an error. */
const HARD_RETRY_TIMEOUT_MS = 60_000;

const NO_SOURCE_MESSAGE = "No playable source was returned for this video.";

export interface VideoStream {
  streamUrl: string | null;
  /** The video the current source belongs to; null while a new one resolves. */
  streamVideoId: string | null;
  streamVariants: StreamVariant[];
  captions: CaptionTrack[];
  audioTracks: AudioTrack[];
  /** Seek-bar preview sheets. */
  storyboard: StoryboardLevel[];
  /** How the current 360 video maps onto its sphere, or null for a flat one. */
  projection: Projection | null;
  /** How many dB louder than the site's target the video plays. */
  loudnessDb: number | null;
  dashManifestUrl: string | null;
  hlsManifestUrl: string | null;
  isLive: boolean;
  sourceMode: SourceMode;
  selectedQualityId: string;
  resumeTime: number;
  loadingStream: boolean;
  streamError: string | null;
  streamErrorKind: string | null;
  /** When an upcoming premiere or stream starts, in epoch milliseconds. */
  streamStartsAtMs: number | null;
  setResumeTime: (time: number) => void;
  /** Reports a published playback position, which recoveries resume from. */
  notePlaybackTime: (time: number) => void;
  onSelectQuality: (variant: StreamVariant | "auto") => void;
  onRetrySource: (reason: string) => void;
  onHardRetry: () => void;
}

/**
 * Resolves a playable stream for the active video and owns all source-mode
 * fallback / quality-switch logic. Captions are mirrored into the player
 * store so sibling panels (Chapters/transcript) can read them without prop drilling.
 */
export function useVideoStream(videoId: string | undefined): VideoStream {
  const currentVideo = usePlayerStore((s) => s.currentVideo);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const setCaptionsInStore = usePlayerStore((s) => s.setCaptions);
  const captionsInStore = usePlayerStore((s) => s.captions);
  const preferredQuality = useAppSettingsStore((s) => s.values[SETTINGS.DEFAULT_QUALITY_WIFI] ?? "1080p");
  const preferredCodec = useAppSettingsStore((s) => s.values[SETTINGS.DEFAULT_VIDEO_CODEC] ?? "H.264");
  const [downloadedPlaybackMode] = useDownloadedVideoPlaybackMode();

  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [streamVideoId, setStreamVideoId] = useState<string | null>(null);
  const [streamVariants, setStreamVariants] = useState<StreamVariant[]>([]);
  const [captions, setCaptions] = useState<CaptionTrack[]>([]);
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [storyboard, setStoryboard] = useState<StoryboardLevel[]>([]);
  const [projection, setProjection] = useState<Projection | null>(null);
  const [loudnessDb, setLoudnessDb] = useState<number | null>(null);
  const [dashManifestUrl, setDashManifestUrl] = useState<string | null>(null);
  const [hlsManifestUrl, setHlsManifestUrl] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [sourceMode, setSourceMode] = useState<SourceMode>("unavailable");
  const [selectedQualityId, setSelectedQualityId] = useState<string>("auto");
  const [resumeTime, setResumeTime] = useState(0);
  const reResolveHistoryRef = useRef<ReResolveHistory | null>(null);
  // The store's clock is not a safe resume point: it belongs to whatever the
  // element last played, and a swap can leave it at 0. Recoveries resume from
  // the position handed to the current source until that source has played.
  const lastPlayedTimeRef = useRef(0);
  const pendingResumeRef = useRef<number | null>(null);
  const hardRetryRef = useRef<() => void>(() => undefined);
  // While fresh links resolve, the old source's failures are expected; switching
  // modes on them would load the links the retry is replacing.
  const hardRetryInFlightRef = useRef(false);
  const [loadingStream, setLoadingStream] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamErrorKind, setStreamErrorKind] = useState<string | null>(null);
  const [streamStartsAtMs, setStreamStartsAtMs] = useState<number | null>(null);

  const streamInfoRef = useRef<StreamInfo | null>(null);
  const attemptedModesRef = useRef<Set<SourceMode>>(new Set());
  const stallExhaustedCyclesRef = useRef(0);
  // Resolution is asynchronous and a user can switch videos mid-flight; only the
  // newest load may write state, so a late answer never overwrites a newer one.
  const loadTokenRef = useRef(0);

  const handResumeToSource = useCallback((time: number) => {
    pendingResumeRef.current = time > 0 ? time : null;
    setResumeTime(time);
  }, []);
  const positionNow = () => recoveryPosition(lastPlayedTimeRef.current, pendingResumeRef.current);
  const notePlaybackTime = useCallback((time: number) => {
    lastPlayedTimeRef.current = time;
    pendingResumeRef.current = null;
  }, []);

  const publishCaptions = useCallback(
    (tracks: CaptionTrack[]) => {
      setCaptions(tracks);
      setCaptionsInStore(tracks);
    },
    [setCaptionsInStore],
  );

  /** A library file plays straight from disk: one source, no network, nothing to record. */
  const playLocalFile = useCallback(
    async (video: VideoSummary, isCurrentLoad: () => boolean) => {
      const local = await getLocalStream(video.id);
      if (!isCurrentLoad()) return;
      const problem = localPlaybackError(local);
      if (problem) throw problem;
      streamInfoRef.current = null;
      attemptedModesRef.current = new Set(["direct"]);
      setSelectedQualityId("auto");
      if (!video.title) {
        usePlayerStore.getState().enrichCurrentVideo(video.id, {
          title: local.title,
          channelName: local.artist,
          durationSeconds: Math.round(local.durationSeconds),
        });
      }
      const handoff = usePlayerStore.getState().consumePipHandoff(video.id);
      handResumeToSource(
        handoff ? handoff.positionSeconds : localResumeSeconds(local.positionSeconds, local.durationSeconds),
      );
      setSourceMode("direct");
      setStreamUrl(local.url);
      setStreamVideoId(video.id);
      publishCaptions(local.captions);
      setIsPlaying(handoff ? handoff.playing : !opensPaused(video.id));
      if (!video.thumbnailUrl) {
        void getLocalCover(video.id).then((cover) => {
          if (cover) usePlayerStore.getState().enrichCurrentVideo(video.id, { thumbnailUrl: cover });
        }, () => {});
      }
    },
    [handResumeToSource, publishCaptions, setIsPlaying],
  );

  useEffect(() => {
    const currentVideo = usePlayerStore.getState().currentVideo;
    if (!currentVideo || currentVideo.id !== videoId) return;

    const loadToken = ++loadTokenRef.current;
    const isCurrentLoad = () => loadTokenRef.current === loadToken;
    hardRetryInFlightRef.current = false;

    const loadStream = async () => {
      setLoadingStream(true);
      setStreamError(null);
      setStreamErrorKind(null);
      stallExhaustedCyclesRef.current = 0;
      recordPlayerEvent(`video resolve start: ${currentVideo.id}`);
      setStreamUrl(null);
      setStreamVideoId(null);
      setDashManifestUrl(null);
      setHlsManifestUrl(null);
      setAudioTracks([]);
      setStoryboard([]);
      setProjection(null);
      setLoudnessDb(null);
      setStreamVariants([]);
      publishCaptions([]);
      setIsLive(false);
      setSourceMode("unavailable");
      lastPlayedTimeRef.current = 0;
      handResumeToSource(0);
      try {
        if (isLocalMediaId(currentVideo.id)) {
          await playLocalFile(currentVideo, isCurrentLoad);
          return;
        }

        // The downloads library is a SQLite read and stream resolution is a
        // network round trip. When the library still has to load, overlap the
        // two instead of paying them back to back — first frame only ever waits
        // on the slower of the pair. Once it is loaded the offline check is
        // synchronous, so a saved video still costs no network at all.
        let streamRequest: Promise<StreamInfo> | null = null;
        if (!useDownloadsLibraryStore.getState().loaded) {
          streamRequest = resolveStreamInfo(currentVideo.id);
          streamRequest.catch(() => {});
          await useDownloadsLibraryStore.getState().ensureLoaded();
          if (!isCurrentLoad()) return;
        }

        const playOfflineDownload = async (fallback: boolean): Promise<boolean> => {
          try {
            const offline = await getOfflineStream(currentVideo.id, "video");
            if (!isCurrentLoad()) return true;
            streamInfoRef.current = null;
            attemptedModesRef.current = new Set(["direct"]);
            setSelectedQualityId("auto");
            const offlineHandoff = resolveHandoff(currentVideo, false);
            handResumeToSource(offlineHandoff.resumeTime);
            setSourceMode("direct");
            setStreamUrl(offline.url);
            setStreamVideoId(currentVideo.id);
            setActiveVideoPlaybackSource(currentVideo.id, fallback ? "offline-fallback" : "offline");
            publishCaptions(offline.captions ?? []);
            setIsPlaying(offlineHandoff.playing);
            if (recordsPlay("video", currentVideo.id) && !isTitleTrailer(currentVideo)) {
              void addWatchRecord({
                videoId: currentVideo.id,
                title: currentVideo.title,
                channelName: currentVideo.channelName,
                channelId: currentVideo.channelId ?? null,
                watchDate: new Date().toISOString(),
                watchDurationSeconds: 0,
                totalDurationSeconds: currentVideo.durationSeconds ?? 0,
                isMusic: isMusicVideo(currentVideo),
              }).catch((err) => console.warn("Failed to record watch history", err));
            }
            return true;
          } catch (offlineError) {
            console.warn("Offline video unavailable, falling back to stream", offlineError);
            return false;
          }
        };

        // A saved video plays straight from disk by default — no stream resolution, no
        // network. When the user prefers streaming online, try the network first and fall
        // back to the downloaded file if offline.
        const hasOfflineDownload = !!findDownloadedRecord(currentVideo.id, "video");
        if (hasOfflineDownload && downloadedPlaybackMode === "offline") {
          if (await playOfflineDownload(false)) return;
        }

        let info: StreamInfo;
        try {
          info = await (streamRequest ?? resolveStreamInfo(currentVideo.id));
        } catch (streamErr) {
          if (hasOfflineDownload && downloadedPlaybackMode === "stream" && (await playOfflineDownload(true))) {
            return;
          }
          throw streamErr;
        }
        if (!isCurrentLoad()) return;
        setActiveVideoPlaybackSource(currentVideo.id, "stream");
        streamInfoRef.current = info;
        attemptedModesRef.current = new Set();
        setStreamVariants(info.variants || []);
        publishCaptions(info.captions || []);
        setAudioTracks(info.audioTracks || []);
        setStoryboard(info.storyboard ?? []);
        setProjection(info.projection ?? null);
        setLoudnessDb(info.loudnessDb ?? null);
        setIsLive(!!info.isLive);

        const canUseAdaptive = (info.audioTracks || []).some((track) => !!track.localUrl);
        const preferredVariant = selectPreferredStreamVariant(
          info.variants || [],
          preferredQuality,
          preferredCodec,
          canUseAdaptive,
        );
        let initialQualityId = preferredVariant?.id || (preferredQuality === "Auto" ? "auto" : selectedQualityId || "auto");
        if (initialQualityId === "null" || !initialQualityId) initialQualityId = "auto";
        setSelectedQualityId(initialQualityId);

        // A live broadcast has no meaningful resume point.
        const handoff = resolveHandoff(currentVideo, !!info.isLive);
        handResumeToSource(handoff.resumeTime);

        const availableModes = computeAvailableSourceModes(info);
        const initialMode: SourceMode = availableModes[0] || "unavailable";
        attemptedModesRef.current.add(initialMode);
        setSourceMode(initialMode);

        if (initialMode === "unavailable") {
          setStreamError(info.isLive ? "This live broadcast did not return a playable manifest." : NO_SOURCE_MESSAGE);
          setStreamErrorKind("streaming");
          recordPlayerEvent(`video resolve produced no source (live=${info.isLive})`);
          return;
        }

        if (initialMode === "hls") {
          setHlsManifestUrl(info.hlsManifestUrl || null);
          setDashManifestUrl(null);
          setStreamUrl(null);
        } else if (initialMode === "dash-native") {
          setHlsManifestUrl(null);
          setDashManifestUrl(info.dashManifestUrl || null);
          setStreamUrl(info.dashManifestUrl || null);
        } else if (initialMode === "sabr-dash") {
          setHlsManifestUrl(null);
          setDashManifestUrl(info.sabr?.manifestUrl || null);
          setStreamUrl(info.sabr?.manifestUrl || null);
        } else {
          setHlsManifestUrl(null);
          setDashManifestUrl(null);
          setStreamUrl(pickDirectVariantUrl(info, initialQualityId, preferredCodec));
        }
        setStreamVideoId(currentVideo.id);

        setIsPlaying(handoff.playing);

        // The history write is a SQLite round trip nothing on screen waits for.
        if (recordsPlay("video", currentVideo.id) && !isTitleTrailer(currentVideo)) {
          void addWatchRecord({
            videoId: currentVideo.id,
            title: currentVideo.title,
            channelName: currentVideo.channelName,
            channelId: currentVideo.channelId ?? null,
            watchDate: new Date().toISOString(),
            watchDurationSeconds: Math.floor(
              readSavedWatchProgress(currentVideo.id, currentVideo.durationSeconds ?? 0),
            ),
            totalDurationSeconds: currentVideo.durationSeconds ?? 0,
            isMusic: isMusicVideo(currentVideo),
          }).catch((err) => console.warn("Failed to record watch history", err));
        }
      } catch (err) {
        if (!isCurrentLoad()) return;
        setStreamUrl(null);
        setStreamVariants([]);
        publishCaptions([]);
        setAudioTracks([]);
        setStoryboard([]);
        setProjection(null);
        setLoudnessDb(null);
        setDashManifestUrl(null);
        setHlsManifestUrl(null);
        setIsLive(false);
        setSelectedQualityId("auto");
        const info = classifyPlayerError(err);
        setStreamError(info.rawMessage);
        setStreamErrorKind(info.kind);
        setStreamStartsAtMs(info.startsAtMs ?? null);
        recordPlayerEvent(`video resolve failed: ${info.kind} (${info.rawMessage})`);
        console.error("Failed to load stream URL", err);
      } finally {
        if (isCurrentLoad()) setLoadingStream(false);
      }
    };

    void loadStream();
    return () => { ++loadTokenRef.current; };
  }, [currentVideo?.id, videoId, setIsPlaying, publishCaptions, preferredCodec, preferredQuality, downloadedPlaybackMode, handResumeToSource, playLocalFile]);

  const onSelectQuality = useCallback(
    (variant: StreamVariant | "auto") => {
      if (variant === "auto") {
        setSelectedQualityId("auto");
        setIsPlaying(true);
        if (dashManifestUrl) return;
        const canUseAdaptive = audioTracks.some((track) => !!track.localUrl);
        const chosenVariant = selectVariantByBandwidth(streamVariants, canUseAdaptive, preferredCodec);
        if (chosenVariant) {
          handResumeToSource(positionNow());
          setStreamUrl(chosenVariant.localUrl);
        }
        return;
      }

      if (!variant.isPlayable) return;
      if (!dashManifestUrl && !variant.hasAudio && !audioTracks.some((track) => !!track.localUrl)) return;

      if (dashManifestUrl) {
        setSelectedQualityId(variant.id);
        setIsPlaying(true);
        return;
      }
      handResumeToSource(positionNow());
      setSelectedQualityId(variant.id);
      setStreamUrl(variant.localUrl);
      setIsPlaying(true);
    },
    [audioTracks, dashManifestUrl, preferredCodec, setIsPlaying, streamVariants, handResumeToSource],
  );

  const onRetrySource = useCallback(
    (reason: string) => {
      if (isLocalMediaId(usePlayerStore.getState().currentVideo?.id)) {
        // One source, read from disk: a media error means it can't be read, so there is nothing
        // to fall back to, and a stall on a slow drive is left to catch up.
        if (reason.startsWith("media-error")) {
          recordPlayerEvent(`local file refused by the media element (${reason})`);
          setStreamError(`Media element refused the file (${reason})`);
          setStreamErrorKind(LOCAL_FORMAT_UNSUPPORTED);
        }
        return;
      }
      const info = streamInfoRef.current;
      if (!info || hardRetryInFlightRef.current) return;
      const available = computeAvailableSourceModes(info);
      const resumeAt = positionNow();

      attemptedModesRef.current.add(sourceMode);
      const next = available.find((mode) => !attemptedModesRef.current.has(mode));

      // Fresh links before another source mode: one built from the same links
      // fails the same way.
      const videoId = usePlayerStore.getState().currentVideo?.id;
      const attempt = {
        videoId: videoId ?? "",
        position: resumeAt,
        isLive: !!info.isLive,
        sourcePlayed: pendingResumeRef.current === null && lastPlayedTimeRef.current > 0,
        hasNextSource: !!next,
      };
      if (videoId && shouldAutoReResolve(reResolveHistoryRef.current, attempt)) {
        reResolveHistoryRef.current = recordAutoReResolve(reResolveHistoryRef.current, videoId, resumeAt);
        recordPlayerEvent(
          `video auto re-resolve ${reResolveHistoryRef.current.count} after ${reason} at ${Math.round(resumeAt)}s`,
        );
        hardRetryRef.current();
        return;
      }
      console.warn("[Watch] source-mode fallback", { reason, from: sourceMode, next, available });
      recordPlayerEvent(`video source fallback: ${reason} from=${sourceMode} next=${next ?? "none"}`);

      if (!next) {
        if (!reason.startsWith("buffering-stall")) {
          setStreamError("Playback failed on all available sources for this video.");
          setStreamErrorKind("streaming");
          recordPlayerEvent("video playback failed: all sources exhausted");
          return;
        }
        // First exhausted stall cycle: let the last source keep buffering.
        // On repeat, surface a real error instead of an endless spinner.
        stallExhaustedCyclesRef.current += 1;
        if (stallExhaustedCyclesRef.current < 2) {
          console.warn("[Watch] stall on last available source; continuing to buffer", { reason });
          return;
        }
        setStreamError("Playback failed on all available sources for this video.");
        setStreamErrorKind("streaming");
        recordPlayerEvent("video playback failed: repeated stalls with all sources exhausted");
        return;
      }

      attemptedModesRef.current.add(next);
      handResumeToSource(info.isLive ? 0 : resumeAt);
      setSourceMode(next);
      if (next === "hls") {
        setHlsManifestUrl(info.hlsManifestUrl || null);
        setDashManifestUrl(null);
        setStreamUrl(null);
      } else if (next === "dash-native") {
        setHlsManifestUrl(null);
        setDashManifestUrl(info.dashManifestUrl || null);
        setStreamUrl(info.dashManifestUrl || null);
      } else if (next === "sabr-dash") {
        setHlsManifestUrl(null);
        setDashManifestUrl(info.sabr?.manifestUrl || null);
        setStreamUrl(info.sabr?.manifestUrl || null);
      } else {
        setHlsManifestUrl(null);
        setDashManifestUrl(null);
        setStreamUrl(pickDirectVariantUrl(info, selectedQualityId || "auto", preferredCodec));
      }
    },
    [sourceMode, selectedQualityId, preferredCodec, handResumeToSource],
  );

  const onHardRetry = useCallback(() => {
    if (!currentVideo) return;
    const resumeAt = streamInfoRef.current?.isLive ? 0 : positionNow();
    // Shares the first load's token, so switching videos drops a late answer.
    const loadToken = ++loadTokenRef.current;
    const isCurrentLoad = () => loadTokenRef.current === loadToken;
    hardRetryInFlightRef.current = true;
    setLoadingStream(true);
    setStreamUrl(null);
    setStreamVariants([]);
    publishCaptions([]);
    setAudioTracks([]);
    setStoryboard([]);
    setProjection(null);
    setLoudnessDb(null);
    setSelectedQualityId("auto");
    setStreamError(null);
    setStreamErrorKind(null);
    stallExhaustedCyclesRef.current = 0;
    recordPlayerEvent(`video hard retry: ${currentVideo.id}`);
    if (isLocalMediaId(currentVideo.id)) {
      void playLocalFile(currentVideo, isCurrentLoad)
        .catch((err) => {
          if (!isCurrentLoad()) return;
          const info = classifyPlayerError(err);
          setStreamError(info.rawMessage);
          setStreamErrorKind(info.kind);
        })
        .finally(() => {
          if (!isCurrentLoad()) return;
          hardRetryInFlightRef.current = false;
          setLoadingStream(false);
        });
      return;
    }
    // A hard retry exists because the resolved URLs stopped working, so it has
    // to walk a fresh client ladder rather than be handed the same answer again.
    invalidateStreamInfo(currentVideo.id);
    void resolveStreamInfo(currentVideo.id, { refresh: true, timeoutMs: HARD_RETRY_TIMEOUT_MS })
      .then((info) => {
        if (!isCurrentLoad()) return;
        streamInfoRef.current = info;
        attemptedModesRef.current = new Set();
        setStreamVariants(info.variants || []);
        publishCaptions(info.captions || []);
        setAudioTracks(info.audioTracks || []);
        setStoryboard(info.storyboard ?? []);
        setProjection(info.projection ?? null);
        setLoudnessDb(info.loudnessDb ?? null);
        setIsLive(!!info.isLive);
        const canUseAdaptive = (info.audioTracks || []).some((track) => !!track.localUrl);
        const preferredVariant = selectPreferredStreamVariant(
          info.variants || [],
          preferredQuality,
          preferredCodec,
          canUseAdaptive,
        );
        const initialQualityId = preferredVariant?.id || "auto";
        setSelectedQualityId(initialQualityId);
        setStreamError(null);
        setStreamErrorKind(null);
        handResumeToSource(resumeAt);

        const mode = computeAvailableSourceModes(info)[0] || "unavailable";
        attemptedModesRef.current.add(mode);
        setSourceMode(mode);
        setStreamVideoId(currentVideo.id);
        if (mode === "unavailable") {
          setHlsManifestUrl(null);
          setDashManifestUrl(null);
          setStreamError(NO_SOURCE_MESSAGE);
          setStreamErrorKind("streaming");
          recordPlayerEvent("video hard retry produced no source");
        } else if (mode === "hls") {
          setHlsManifestUrl(info.hlsManifestUrl || null);
          setDashManifestUrl(null);
          setStreamUrl(null);
        } else if (mode === "dash-native") {
          setHlsManifestUrl(null);
          setDashManifestUrl(info.dashManifestUrl || null);
          setStreamUrl(info.dashManifestUrl || null);
        } else if (mode === "sabr-dash") {
          setHlsManifestUrl(null);
          setDashManifestUrl(info.sabr?.manifestUrl || null);
          setStreamUrl(info.sabr?.manifestUrl || null);
        } else {
          setHlsManifestUrl(null);
          setDashManifestUrl(null);
          setStreamUrl(pickDirectVariantUrl(info, initialQualityId, preferredCodec));
        }
      })
      .catch((err) => {
        if (!isCurrentLoad()) return;
        const info = classifyPlayerError(err);
        setStreamError(info.rawMessage);
        setStreamErrorKind(info.kind);
        setStreamStartsAtMs(info.startsAtMs ?? null);
        recordPlayerEvent(`video hard retry failed: ${info.kind} (${info.rawMessage})`);
      })
      .finally(() => {
        if (!isCurrentLoad()) return;
        hardRetryInFlightRef.current = false;
        setLoadingStream(false);
      });
  }, [currentVideo, preferredCodec, preferredQuality, publishCaptions, handResumeToSource, playLocalFile]);
  hardRetryRef.current = onHardRetry;

  return {
    streamUrl,
    streamVideoId,
    streamVariants,
    // A subtitle file picked for a library video joins through the store.
    captions: isLocalMediaId(videoId) ? captionsInStore : captions,
    audioTracks,
    storyboard,
    projection,
    loudnessDb,
    dashManifestUrl,
    hlsManifestUrl,
    isLive,
    sourceMode,
    selectedQualityId,
    resumeTime,
    loadingStream,
    streamError,
    streamErrorKind,
    streamStartsAtMs,
    setResumeTime,
    notePlaybackTime,
    onSelectQuality,
    onRetrySource,
    onHardRetry,
  };
}
