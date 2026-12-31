import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import * as dashjs from "dashjs";
import { createShortDashPlayer, selectShortDashTracks, shortDashCodecs, type ShortDashTracks } from "../../lib/shortDash";
import { IS_LINUX_RUNTIME, IS_MACOS_RUNTIME } from "../../lib/platform";
import {
  ArrowDown,
  AudioLines,
  Bug,
  Captions,
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Gauge,
  Info,
  Link,
  Lock,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  Settings,
  SlidersHorizontal,
  ThumbsUp,
  X,
} from "lucide-react";
import type { PlaybackRate } from "../../store/usePlayerStore";
import { SETTINGS } from "../../lib/settings/schema";
import { useSubtitlesByDefault } from "../../lib/settings/useSubtitlesByDefault";
import { youtubeShortsUrl, youtubeWatchUrl } from "../../lib/youtubeUrl";
import { copyText } from "../../lib/clipboard";
import { setMediaSpeed } from "../../lib/setMediaSpeed";
import { getString } from "../../lib/i18n/index";
import { setSettingValue, useAppSettingsStore } from "../../store/useAppSettingsStore";
import {
  formatPlaybackRate,
  normalizePlaybackRate,
  parseCustomSpeedPresets,
  SAME_AS_VIDEOS,
  selectPreferredCaptionId,
  shortsSpeedRule,
} from "../../lib/settings/playerRuntime";
import { LONG_PRESS_MS, longPressRate } from "../../lib/pointerGesture";
import {
  SHORT_HOLD_BOOST_MS,
  SHORT_HOLD_MENU_MS,
  SHORT_SPEED_LOCK_DRAG_PX,
  classifyShortHoldZone,
  didDragDownToLockSpeed,
  didExceedHoldCancelDistance,
  type ShortHoldZone,
} from "../../lib/shortTouchGesture";
import {
  AUDIO_HOLD_RELEASE_DRIFT_SECONDS,
  decideExternalAudioSync,
} from "../../lib/externalAudioSync";
import { pastListedEnd, playableLength } from "../../lib/audio/listedLength";
import { useSubtitleSettingsSync } from "../../lib/useSubtitleSettingsSync";
import type { AudioTrack, CaptionTrack, StreamVariant } from "../../types/video";
import { ShortScrubber, ShortStats, ShortSubtitles } from "./ShortTimeViews";
import { noteShortEnded, noteShortProgress } from "../../lib/shortViews";
import { listenForShortsKeys } from "../../lib/shortsKeys";
import { useVideoEq } from "../../lib/audio/useVideoEq";
import { useVideoEqAvailable } from "../../lib/audio/useVideoEqAvailable";
import { useEqActive } from "../../lib/audio/eq/useEqualizer";
import { useEqStore } from "../../store/useEqStore";
import { QualityTierMark } from "../ui/QualityTierMark";
import { qualityTier, variantHeight } from "../../lib/qualityTier";

/** While it seeks, WebKit still reports an element as ready for where it was. */
const canPlayOn = (element: HTMLMediaElement): boolean =>
  !element.seeking && element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;

interface ShortVideoSurfaceProps {
  videoId: string;
  dashUrl: string | null;
  videoUrl: string | null;
  audioUrl: string | null;
  audioTracks: AudioTrack[];
  selectedAudioTrackId: string | null;
  onSelectAudioTrack: (id: string) => void;
  onDoubleClickLike: () => void;
  qualities: StreamVariant[];
  captions: CaptionTrack[];
  selectedQualityId: string;
  onSelectQuality: (variant: StreamVariant | "auto") => void;
  poster?: string;
  active: boolean;
  muted: boolean;
  volume: number;
  playbackMode: string;
  autoScrollSeconds: number;
  onRequestAdvance?: () => void;
  onError?: () => void;
  /** Hides on-video chrome (settings, captions, scrubber) for mobile Clear screen mode. */
  hideControls?: boolean;
  /** Mirrors Clear screen state inside the gear settings sheet. */
  clearScreen?: boolean;
  onToggleClearScreen?: () => void;
  /**
   * When set (mobile Shorts), splits long-press into center (~0.8s -> open Shorts menu)
   * and left/right edges (~0.65s -> 2x speed, slide down to lock).
   */
  onLongPressMenu?: () => void;
}

type SettingsPane = "root" | "speed" | "quality" | "captions" | "audio";

// Long enough to read a double click, short enough that a single click still feels immediate.
const DOUBLE_CLICK_WAIT_MS = 220;
const LIKE_BURST_MS = 700;
/** How long a picture that is ready waits for its sound before it starts without it. */
const MAX_SOUND_WAIT_MS = 5000;
/** How long a sound that was told to play may take to get going before the picture starts anyway. */
const MAX_SOUND_LEAD_IN_MS = 600;
const SOUND_LEAD_IN_CHECK_MS = 20;
/** How far before the listed end of a Short its picture can run out. */
const LAST_FRAME_MARGIN_SECONDS = 0.5;
/** A clock that has moved by less than this has not really started: WebKit reports a trace of time at once. */
const SOUND_STARTED_SECONDS = 0.01;
type ContextMenuState = { x: number; y: number };

const DEFAULT_SPEED_OPTIONS: PlaybackRate[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const minutes = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ShortVideoSurface({
  videoId,
  dashUrl,
  videoUrl,
  audioUrl,
  audioTracks,
  selectedAudioTrackId,
  onSelectAudioTrack,
  onDoubleClickLike,
  qualities,
  captions,
  selectedQualityId,
  onSelectQuality,
  poster,
  active,
  muted,
  volume,
  playbackMode,
  autoScrollSeconds,
  onRequestAdvance,
  onError,
  hideControls = false,
  clearScreen = false,
  onToggleClearScreen,
  onLongPressMenu,
}: ShortVideoSurfaceProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const dashRef = useRef<dashjs.MediaPlayerClass | null>(null);
  const userPausedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousRateRef = useRef<PlaybackRate | null>(null);
  const longPressActiveRef = useRef(false);
  const suppressClickRef = useRef(false);
  const appliedInitialRateForRef = useRef<string | null>(null);
  const autoAdvanceFiredRef = useRef(false);
  const lastAudioResyncAtRef = useRef(0);
  // Starts the loaded Short, or does nothing until its picture and sound are ready.
  const startPlaybackRef = useRef<() => void>(() => {});
  // The same when the viewer pressed play, which does not wait for the picture to be ready.
  const playNowRef = useRef<() => void>(() => {});
  const mutedRef = useRef(muted);
  const volumeRef = useRef(volume);
  const audioUrlRef = useRef(audioUrl);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    audioUrlRef.current = audioUrl;
  }, [audioUrl]);

  useEffect(() => {
    volumeRef.current = volume;
    const video = videoRef.current;
    const audio = audioRef.current;
    if (video) video.volume = volume;
    if (audio) audio.volume = volume;
  }, [volume]);
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  const [userPaused, setUserPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPane, setSettingsPane] = useState<SettingsPane>("root");
  const [selectedCaptionId, setSelectedCaptionId] = useState("off");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [statsVisible, setStatsVisible] = useState(false);
  const [isBoosting, setIsBoosting] = useState(false);
  const [speedLocked, setSpeedLocked] = useState(false);
  const [speedLockProgress, setSpeedLockProgress] = useState(0);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const speedLockedRef = useRef(false);
  const menuTriggeredRef = useRef(false);
  const lockedReturnRateRef = useRef<PlaybackRate | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number; zone: ShortHoldZone } | null>(null);

  const rememberPlaybackSpeed = useAppSettingsStore((state) => state.values[SETTINGS.REMEMBER_PLAYBACK_SPEED] === "true");
  const playbackSpeedSetting = useAppSettingsStore((state) => state.values[SETTINGS.PLAYBACK_SPEED] ?? "1.0");
  const shortsSpeedSetting = useAppSettingsStore((state) => state.values[SETTINGS.SHORTS_PLAYBACK_SPEED] ?? SAME_AS_VIDEOS);
  const customSpeedsEnabled = useAppSettingsStore((state) => state.values[SETTINGS.CUSTOM_SPEEDS_ENABLED] === "true");
  const customSpeedPresets = useAppSettingsStore((state) => state.values[SETTINGS.CUSTOM_SPEED_PRESETS] ?? "");
  const longPressSpeedSetting = useAppSettingsStore((state) => state.values[SETTINGS.LONG_PRESS_PLAYBACK_SPEED] ?? "2.0");
  const speedSliderEnabled = useAppSettingsStore((state) => state.values[SETTINGS.SPEED_SLIDER_ENABLED] === "true");
  const subtitlesEnabled = useSubtitlesByDefault("shorts");
  const preferredSubtitleLanguage = useAppSettingsStore((state) => state.values[SETTINGS.PREFERRED_SUBTITLE_LANGUAGE] ?? "en");

  useSubtitleSettingsSync();

  const speedRule = shortsSpeedRule(shortsSpeedSetting, playbackSpeedSetting, rememberPlaybackSpeed);
  const defaultPlaybackRate = speedRule.startRate;
  const pickedSpeedSavesTo = speedRule.savesTo;
  // Kept here, not in the player store: a video in the mini player plays at the store's speed.
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(defaultPlaybackRate);
  const longPressPlaybackRate = longPressRate(longPressSpeedSetting);
  const speedOptions = parseCustomSpeedPresets(customSpeedPresets, customSpeedsEnabled);
  const selectedCaption = captions.find((caption) => caption.id === selectedCaptionId) ?? null;
  const selectedAudioTrack =
    audioTracks.find((track) => track.id === selectedAudioTrackId) ??
    audioTracks.find((track) => track.isDefault) ??
    audioTracks[0] ??
    null;
  const selectedVariant = qualities.find((quality) => quality.id === selectedQualityId) ?? null;
  const selectedQualityLabel =
    selectedQualityId === "auto" ? "Auto" : selectedVariant?.qualityLabel || selectedQualityId;

  // Lining up two media elements takes a seek on the sound, which WebKitGTK can leave hanging. WebKit on
  // macOS reads these files from their start, so a seek or another quality waits for all of it. There
  // one player carries both tracks.
  const [failedDashUrl, setFailedDashUrl] = useState<string | null>(null);
  // The manifest names its tracks after the same ids, so both ways play the same quality and language.
  const dashTracks: ShortDashTracks = {
    video: qualities.find((quality) => quality.localUrl === videoUrl && quality.isVideoOnly) ?? null,
    audio: audioTracks.find((track) => track.localUrl === audioUrl) ?? null,
  };
  const prefersDash =
    (IS_LINUX_RUNTIME || IS_MACOS_RUNTIME) && !!dashTracks.video && failedDashUrl !== dashUrl;
  const useDash = !!dashUrl && (!videoUrl || prefersDash);
  const dashCodecs = useDash ? shortDashCodecs(dashTracks) : null;
  const directUrl = useDash ? null : videoUrl;
  const useDirect = !!directUrl;
  const dashTracksRef = useRef(dashTracks);
  const dashReadyRef = useRef(false);
  const dashStartedRef = useRef(false);
  // A seek made while the manifest player starts, which would otherwise go to its own start position.
  const pendingSeekRef = useRef<number | null>(null);
  const dashFallbackRef = useRef({ hasDirect: !!videoUrl, onError });
  // Where this Short was when its source changed, so another quality or new links carry on from there.
  const resumeRef = useRef({ videoId, seconds: 0 });
  // YouTube's own length: WebKit on macOS reports some of these files at twice theirs.
  const listedMs = (qualities.find((quality) => quality.localUrl === videoUrl) ?? qualities[0])?.approxDurationMs;
  const listedSeconds = listedMs ? listedMs / 1000 : null;
  const listedSecondsRef = useRef(listedSeconds);
  useEffect(() => {
    listedSecondsRef.current = listedSeconds;
  }, [listedSeconds]);
  useEffect(() => {
    dashTracksRef.current = dashTracks;
    dashFallbackRef.current.hasDirect = !!videoUrl;
    dashFallbackRef.current.onError = onError;
  });
  const hasSeparateAudio = useDirect && !!audioUrl && audioUrl !== videoUrl;
  useVideoEq(videoRef, audioRef, hasSeparateAudio ? audioUrl : null, 1);
  const eqActive = useEqActive();
  const eqAvailable = useVideoEqAvailable();
  const eqEditorHosted = useEqStore((s) => s.editorHosted);
  const openEqEditor = useEqStore((s) => s.setEditorOpen);
  const [likeBurst, setLikeBurst] = useState(false);
  const singleClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const likeBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (singleClickTimerRef.current) clearTimeout(singleClickTimerRef.current);
      if (likeBurstTimerRef.current) clearTimeout(likeBurstTimerRef.current);
    },
    [],
  );
  const shouldLoop = playbackMode === "loop";

  useEffect(() => {
    userPausedRef.current = userPaused;
  }, [userPaused]);

  useEffect(() => {
    if (!active) {
      setSettingsOpen(false);
      setContextMenu(null);
      setStatsVisible(false);
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      longPressActiveRef.current = false;
      menuTriggeredRef.current = false;
      pointerStartRef.current = null;
      setIsBoosting(false);
      setSpeedLockProgress(0);
      if (speedLockedRef.current) {
        const returnRate = lockedReturnRateRef.current ?? defaultPlaybackRate;
        speedLockedRef.current = false;
        lockedReturnRateRef.current = null;
        setSpeedLocked(false);
        setPlaybackRate(returnRate);
      }
    }
  }, [active, defaultPlaybackRate]);

  useEffect(() => {
    autoAdvanceFiredRef.current = false;
  }, [active, audioUrl, autoScrollSeconds, dashUrl, directUrl, playbackMode]);

  useEffect(() => {
    if (!settingsOpen) setSettingsPane("root");
  }, [settingsOpen]);

  useEffect(() => {
    if (!active || appliedInitialRateForRef.current === videoId) return;
    appliedInitialRateForRef.current = videoId;
    setPlaybackRate(defaultPlaybackRate);
  }, [active, defaultPlaybackRate, setPlaybackRate, videoId]);

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (video) setMediaSpeed(video, playbackRate);
    if (audio) setMediaSpeed(audio, playbackRate);
  }, [playbackRate, videoUrl, audioUrl]);

  useEffect(() => {
    if (!subtitlesEnabled) {
      setSelectedCaptionId("off");
      return;
    }
    setSelectedCaptionId(selectPreferredCaptionId(captions, preferredSubtitleLanguage) ?? "off");
  }, [captions, preferredSubtitleLanguage, subtitlesEnabled]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video) return;

    let syncTimer: number | null = null;
    let soundWaitTimer: number | undefined;
    let leadInTimer: number | undefined;
    let loopTimer: number | undefined;

    const teardown = () => {
      startPlaybackRef.current = () => {};
      playNowRef.current = () => {};
      window.clearTimeout(soundWaitTimer);
      soundWaitTimer = undefined;
      window.clearTimeout(leadInTimer);
      leadInTimer = undefined;
      window.clearTimeout(loopTimer);
      if (syncTimer != null) {
        window.clearInterval(syncTimer);
        syncTimer = null;
      }
      try {
        dashRef.current?.destroy();
      } catch {
        dashRef.current = null;
      }
      dashRef.current = null;
      dashReadyRef.current = false;
      dashStartedRef.current = false;
      pendingSeekRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    };

    // Without metadata the element has no position yet, and the one still to be applied counts.
    const rememberPosition = () => {
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        resumeRef.current = { videoId, seconds: video.ended ? 0 : video.currentTime };
      }
    };

    if (!active || resumeRef.current.videoId !== videoId) {
      resumeRef.current = { videoId, seconds: 0 };
      setUserPaused(false);
      userPausedRef.current = false;
    }
    const resumeAt = resumeRef.current.seconds;

    if (!active) {
      setDuration(0);
      teardown();
      return teardown;
    }

    if (directUrl) {
      teardown();
      video.src = directUrl;
      video.loop = shouldLoop && !hasSeparateAudio;
      video.muted = hasSeparateAudio ? true : mutedRef.current;
      video.volume = volumeRef.current;

      if (audio && hasSeparateAudio && audioUrlRef.current) {
        audio.src = audioUrlRef.current;
        audio.loop = shouldLoop;
        audio.muted = mutedRef.current;
        audio.volume = volumeRef.current;
        setMediaSpeed(audio, playbackRate);
      }

      const sound = audio && hasSeparateAudio ? audio : null;
      // The sound waits while a stalled picture catches up.
      let soundHeld = false;
      let lastVideoTime = -1;

      const moveSoundToPicture = () => {
        if (!sound) return;
        lastAudioResyncAtRef.current = performance.now();
        try {
          sound.currentTime = video.currentTime;
        } catch {
        }
      };

      const playPicture = () => {
        leadInTimer = undefined;
        if (!userPausedRef.current) void video.play().catch(() => {});
      };

      // A media element needs a moment after play() before its clock moves, about 0.3 s for the
      // sound in WKWebView. The picture waits for that, or the sound stays that far behind it.
      const playPictureWithSound = (from: number, until: number) => {
        if (!sound || Math.abs(sound.currentTime - from) > SOUND_STARTED_SECONDS || performance.now() >= until) playPicture();
        else leadInTimer = window.setTimeout(() => playPictureWithSound(from, until), SOUND_LEAD_IN_CHECK_MS);
      };

      const startTogether = (withoutSound = false) => {
        if (leadInTimer !== undefined || userPausedRef.current) return;
        if (!canPlayOn(video)) {
          if (withoutSound) playPicture();
          return;
        }
        if (sound) {
          const soundReady = canPlayOn(sound);
          if (video.paused && !soundReady && !sound.error && !withoutSound && !mutedRef.current) {
            soundWaitTimer ??= window.setTimeout(() => {
              soundWaitTimer = undefined;
              startTogether(true);
            }, MAX_SOUND_WAIT_MS);
            return;
          }
          if (soundReady && !soundHeld) {
            if (sound.paused && Math.abs(sound.currentTime - video.currentTime) > AUDIO_HOLD_RELEASE_DRIFT_SECONDS) {
              moveSoundToPicture();
            }
            const from = sound.currentTime;
            if (sound.paused) void sound.play().catch(() => {});
            if (video.paused) {
              window.clearTimeout(soundWaitTimer);
              soundWaitTimer = undefined;
              playPictureWithSound(from, performance.now() + MAX_SOUND_LEAD_IN_MS);
              return;
            }
          }
        }
        window.clearTimeout(soundWaitTimer);
        soundWaitTimer = undefined;
        playPicture();
      };
      const start = () => startTogether();
      startPlaybackRef.current = start;
      // WebKit can stop loading a paused video before it is ready, and only play() starts it again.
      // The sound joins once the picture runs: it is stopped for a moment so both start together.
      let playingAhead = false;
      const playNow = () => {
        if (userPausedRef.current) return;
        if (pastListedEnd(video.currentTime, video.duration, listedSecondsRef.current)) video.currentTime = 0;
        if (canPlayOn(video)) {
          start();
          return;
        }
        playingAhead = !!sound;
        soundHeld = !!sound;
        void video.play().catch(() => {});
      };
      playNowRef.current = playNow;

      const handlePlaying = () => {
        if (!playingAhead) syncSound();
        else if (canPlayOn(video)) video.pause();
      };

      const handlePictureReady = () => {
        if (playingAhead) handlePlaying();
        else start();
      };

      const holdSound = () => {
        if (!sound || sound.paused) return;
        soundHeld = true;
        sound.pause();
      };

      const syncSound = () => {
        if (!sound || video.paused || (sound.paused && !soundHeld)) return;
        const action = decideExternalAudioSync({
          drift: sound.currentTime - video.currentTime,
          held: soundHeld,
          videoAdvancing: video.currentTime !== lastVideoTime,
          videoStarved: video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
          audioSeeking: sound.seeking,
          audioReadyState: sound.readyState,
          msSinceLastRealign: performance.now() - lastAudioResyncAtRef.current,
        });
        lastVideoTime = video.currentTime;
        if (action === "hold") holdSound();
        else if (action === "realign") moveSoundToPicture();
        else if (action === "resume") {
          soundHeld = false;
          startTogether();
        }
      };

      const pauseSound = () => {
        if (!video.paused) return;
        soundHeld = false;
        if (playingAhead) {
          playingAhead = false;
          start();
          return;
        }
        sound?.pause();
      };

      const advanceOnce = () => {
        if (autoAdvanceFiredRef.current) return;
        autoAdvanceFiredRef.current = true;
        onRequestAdvance?.();
      };

      const loopBoth = () => {
        video.currentTime = 0;
        soundHeld = false;
        moveSoundToPicture();
        startTogether();
      };

      const handleEnded = () => {
        noteShortEnded(videoId);
        if (shouldLoop) {
          loopBoth();
          return;
        }
        advanceOnce();
      };

      // The last frame comes a moment before the listed end, and there WebKit waits for more data.
      const endAtRealLength = (event: Event) => {
        const reached = video.currentTime + (event.type === "waiting" ? LAST_FRAME_MARGIN_SECONDS : 0);
        if (!pastListedEnd(reached, video.duration, listedSecondsRef.current)) return;
        if (!shouldLoop) video.pause();
        handleEnded();
      };

      const resume = (event: Event) => {
        (event.currentTarget as HTMLMediaElement).currentTime = resumeAt;
        if (event.currentTarget === video) playNow();
      };
      if (resumeAt > 0) {
        video.addEventListener("loadedmetadata", resume, { once: true });
        sound?.addEventListener("loadedmetadata", resume, { once: true });
      }
      video.addEventListener("canplay", handlePictureReady);
      video.addEventListener("seeked", handlePictureReady);
      video.addEventListener("waiting", holdSound);
      video.addEventListener("playing", handlePlaying);
      video.addEventListener("pause", pauseSound);
      video.addEventListener("timeupdate", endAtRealLength);
      video.addEventListener("waiting", endAtRealLength);
      video.addEventListener("ended", handleEnded);
      sound?.addEventListener("canplay", start);
      sound?.addEventListener("seeked", start);
      sound?.addEventListener("error", start);
      if (sound) syncTimer = window.setInterval(syncSound, 1_000);

      video.load();

      return () => {
        rememberPosition();
        video.removeEventListener("loadedmetadata", resume);
        sound?.removeEventListener("loadedmetadata", resume);
        video.removeEventListener("canplay", handlePictureReady);
        video.removeEventListener("seeked", handlePictureReady);
        video.removeEventListener("waiting", holdSound);
        video.removeEventListener("playing", handlePlaying);
        video.removeEventListener("pause", pauseSound);
        video.removeEventListener("timeupdate", endAtRealLength);
        video.removeEventListener("waiting", endAtRealLength);
        video.removeEventListener("ended", handleEnded);
        sound?.removeEventListener("canplay", start);
        sound?.removeEventListener("seeked", start);
        sound?.removeEventListener("error", start);
        teardown();
      };
    }

    if (useDash && dashUrl) {
      teardown();
      video.loop = false;
      video.muted = mutedRef.current;
      video.volume = volumeRef.current;
      const player = createShortDashPlayer(dashUrl, dashTracksRef.current);
      const dashEvents = dashjs.MediaPlayer.events;
      const playDash = () => {
        if (!userPausedRef.current) void video.play().catch(() => {});
      };
      startPlaybackRef.current = playDash;
      playNowRef.current = playDash;
      const handleReady = () => {
        dashReadyRef.current = true;
        selectShortDashTracks(player, dashTracksRef.current);
        playDash();
      };
      const applyPendingSeek = () => {
        const seconds = pendingSeekRef.current;
        pendingSeekRef.current = null;
        dashStartedRef.current = true;
        if (seconds !== null) video.currentTime = seconds;
      };
      const handleDashError = () => {
        const fallback = dashFallbackRef.current;
        if (!fallback.hasDirect) {
          fallback.onError?.();
          return;
        }
        rememberPosition();
        setFailedDashUrl(dashUrl);
      };
      const handleEnded = () => {
        noteShortEnded(videoId);
        if (shouldLoop) {
          // dash.js pauses the video in its own "ended" listener, so start over once it has.
          loopTimer = window.setTimeout(() => {
            video.currentTime = 0;
            playDash();
          });
          return;
        }
        if (autoAdvanceFiredRef.current) return;
        autoAdvanceFiredRef.current = true;
        onRequestAdvance?.();
      };
      player.on(dashEvents.STREAM_INITIALIZED, handleReady);
      player.on(dashEvents.ERROR, handleDashError);
      video.addEventListener("canplay", applyPendingSeek);
      video.addEventListener("ended", handleEnded);
      player.initialize(video, dashUrl, !userPausedRef.current, resumeAt || undefined);
      dashRef.current = player;

      return () => {
        rememberPosition();
        player.off(dashEvents.STREAM_INITIALIZED, handleReady);
        player.off(dashEvents.ERROR, handleDashError);
        video.removeEventListener("canplay", applyPendingSeek);
        video.removeEventListener("ended", handleEnded);
        teardown();
      };
    }

    return teardown;
  }, [active, dashCodecs, dashUrl, directUrl, hasSeparateAudio, onRequestAdvance, playbackMode, shouldLoop, useDash, videoId]);

  // Another quality or audio language in the same codec only changes the track: the position and a pause stay.
  useEffect(() => {
    if (dashRef.current && dashReadyRef.current) selectShortDashTracks(dashRef.current, dashTracksRef.current);
  }, [dashTracks.audio?.id, dashTracks.video?.id]);

  // Another audio language is only another audio file: the picture, its position and a pause all stay.
  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!active || !video || !audio || !hasSeparateAudio || !audioUrl) return;
    if (audio.getAttribute("src") === audioUrl) return;
    lastAudioResyncAtRef.current = performance.now();
    audio.src = audioUrl;
    setMediaSpeed(audio, playbackRate);
    audio.currentTime = video.currentTime;
    if (!video.paused && !userPausedRef.current) void audio.play().catch(() => {});
  }, [active, audioUrl, hasSeparateAudio, playbackRate]);

  // Checked from the time tick below instead of from position state, which re-rendered the
  // whole surface on every tick.
  const advanceAfterIntervalRef = useRef<(seconds: number) => void>(() => {});
  useEffect(() => {
    advanceAfterIntervalRef.current = (seconds) => {
      if (!active || playbackMode !== "auto_interval" || autoAdvanceFiredRef.current) return;
      const intervalSeconds = Math.min(20, Math.max(5, autoScrollSeconds));
      if (duration > 0 && duration <= intervalSeconds) return;
      if (seconds < intervalSeconds) return;
      autoAdvanceFiredRef.current = true;
      onRequestAdvance?.();
    };
  }, [active, autoScrollSeconds, duration, onRequestAdvance, playbackMode]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const syncProgress = () => {
      advanceAfterIntervalRef.current(video.currentTime || 0);
      const length = Number.isFinite(video.duration) ? playableLength(video.duration, listedSecondsRef.current) : 0;
      if (length > 0) setDuration(length);
      noteShortProgress(videoId, (video.currentTime || 0) * 1000, length * 1000);
    };

    video.addEventListener("timeupdate", syncProgress);
    video.addEventListener("durationchange", syncProgress);
    video.addEventListener("loadedmetadata", syncProgress);
    return () => {
      video.removeEventListener("timeupdate", syncProgress);
      video.removeEventListener("durationchange", syncProgress);
      video.removeEventListener("loadedmetadata", syncProgress);
    };
  }, [dashUrl, videoUrl, videoId]);

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (hasSeparateAudio && audio) {
      if (video) video.muted = true;
      audio.muted = muted;
    } else if (video) {
      video.muted = muted;
    }
    if (active && video && !video.ended) startPlaybackRef.current();
  }, [active, audioUrl, hasSeparateAudio, muted, videoUrl]);

  const togglePlayback = useCallback(() => {
    if (!active) return;
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video) return;

    if (video.paused) {
      userPausedRef.current = false;
      setUserPaused(false);
      playNowRef.current();
    } else {
      userPausedRef.current = true;
      setUserPaused(true);
      video.pause();
      if (audio && hasSeparateAudio) audio.pause();
    }
  }, [active, hasSeparateAudio]);

  const selectPlaybackRate = useCallback(
    (nextRate: number) => {
      const normalized = normalizePlaybackRate(nextRate);
      speedLockedRef.current = false;
      lockedReturnRateRef.current = null;
      setSpeedLocked(false);
      setSpeedLockProgress(0);
      setPlaybackRate(normalized);
      if (pickedSpeedSavesTo === "shorts") {
        void setSettingValue(SETTINGS.SHORTS_PLAYBACK_SPEED, formatPlaybackRate(normalized));
      } else if (pickedSpeedSavesTo === "videos") {
        void setSettingValue(SETTINGS.PLAYBACK_SPEED, formatPlaybackRate(normalized));
      }
    },
    [pickedSpeedSavesTo, setPlaybackRate],
  );

  const unlockSpeed = useCallback(() => {
    const returnRate = lockedReturnRateRef.current ?? defaultPlaybackRate;
    lockedReturnRateRef.current = null;
    speedLockedRef.current = false;
    setSpeedLocked(false);
    setSpeedLockProgress(0);
    setPlaybackRate(returnRate);
  }, [defaultPlaybackRate]);

  const restorePlaybackRate = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
    if (longPressActiveRef.current || menuTriggeredRef.current) {
      if (longPressActiveRef.current && !speedLockedRef.current && previousRateRef.current !== null) {
        setPlaybackRate(previousRateRef.current);
      }
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, onLongPressMenu ? 250 : 0);
    }
    longPressActiveRef.current = false;
    menuTriggeredRef.current = false;
    previousRateRef.current = null;
    setIsBoosting(false);
    setSpeedLockProgress(0);
  }, [onLongPressMenu, setPlaybackRate]);

  const showCopied = useCallback((label: string) => {
    setCopiedLabel(label);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedLabel(null), 1400);
  }, []);

  const handlePointerMoveCoords = useCallback(
    (clientX: number, clientY: number) => {
      const start = pointerStartRef.current;
      if (!start) return;
      const dx = clientX - start.x;
      const dy = clientY - start.y;
      if (!longPressActiveRef.current) {
        if (didExceedHoldCancelDistance(dx, dy)) {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          pointerStartRef.current = null;
        }
        return;
      }
      if (!onLongPressMenu || speedLockedRef.current || start.zone !== "edge") return;
      setSpeedLockProgress(clamp(dy / SHORT_SPEED_LOCK_DRAG_PX, 0, 1));
      if (didDragDownToLockSpeed(dy)) {
        speedLockedRef.current = true;
        lockedReturnRateRef.current = previousRateRef.current ?? defaultPlaybackRate;
        previousRateRef.current = null;
        setSpeedLocked(true);
        setIsBoosting(false);
        setSpeedLockProgress(1);
      }
    },
    [defaultPlaybackRate, onLongPressMenu],
  );

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !onLongPressMenu) return;
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      if (longPressActiveRef.current) {
        // Keep vertical ShortsFeed scroll from firing while sliding down to lock 2x speed.
        event.preventDefault();
      }
      handlePointerMoveCoords(touch.clientX, touch.clientY);
    };
    surface.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => surface.removeEventListener("touchmove", onTouchMove);
  }, [handlePointerMoveCoords, onLongPressMenu]);

  const beginMobileHold = useCallback(
    (clientX: number, clientY: number, rect: DOMRect) => {
      if (!active || !onLongPressMenu) return;
      setContextMenu(null);
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      const zone = classifyShortHoldZone(clientX - rect.left, rect.width);
      pointerStartRef.current = { x: clientX, y: clientY, zone };

      if (zone === "center") {
        longPressTimerRef.current = setTimeout(() => {
          longPressTimerRef.current = null;
          pointerStartRef.current = null;
          menuTriggeredRef.current = true;
          suppressClickRef.current = true;
          onLongPressMenu();
        }, SHORT_HOLD_MENU_MS);
        return;
      }

      if (longPressPlaybackRate === null) return;
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        if (speedLockedRef.current) {
          longPressActiveRef.current = true;
          return;
        }
        previousRateRef.current = playbackRate;
        longPressActiveRef.current = true;
        setIsBoosting(true);
        setSpeedLockProgress(0);
        setPlaybackRate(longPressPlaybackRate);
      }, SHORT_HOLD_BOOST_MS);
    },
    [active, longPressPlaybackRate, onLongPressMenu, playbackRate, setPlaybackRate],
  );

  const handleTouchStart = useCallback(
    (event: React.TouchEvent<HTMLDivElement>) => {
      if (!onLongPressMenu) return;
      if (event.touches.length !== 1) {
        restorePlaybackRate();
        return;
      }
      const touch = event.touches[0]!;
      beginMobileHold(touch.clientX, touch.clientY, event.currentTarget.getBoundingClientRect());
    },
    [beginMobileHold, onLongPressMenu, restorePlaybackRate],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!active || event.button !== 0) return;
      if (onLongPressMenu) {
        // Touch holds use touchstart/touchend so WKWebView's ~500ms pointercancel cannot abort them.
        if (event.pointerType === "touch") return;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {}
        beginMobileHold(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
        return;
      }
      setContextMenu(null);
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      if (longPressPlaybackRate === null) return;
      longPressTimerRef.current = setTimeout(() => {
        previousRateRef.current = playbackRate;
        longPressActiveRef.current = true;
        setIsBoosting(true);
        setPlaybackRate(longPressPlaybackRate);
      }, LONG_PRESS_MS);
    },
    [active, beginMobileHold, longPressPlaybackRate, onLongPressMenu, playbackRate, setPlaybackRate],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!onLongPressMenu || event.pointerType === "touch") return;
      handlePointerMoveCoords(event.clientX, event.clientY);
    },
    [handlePointerMoveCoords, onLongPressMenu],
  );

  const handleSurfaceClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }
      if (contextMenu) {
        setContextMenu(null);
        return;
      }
      if (singleClickTimerRef.current) clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = setTimeout(() => {
        singleClickTimerRef.current = null;
        togglePlayback();
      }, DOUBLE_CLICK_WAIT_MS);
    },
    [contextMenu, togglePlayback],
  );

  const handleSurfaceDoubleClick = useCallback(() => {
    if (singleClickTimerRef.current) clearTimeout(singleClickTimerRef.current);
    singleClickTimerRef.current = null;
    onDoubleClickLike();
    setLikeBurst(true);
    if (likeBurstTimerRef.current) clearTimeout(likeBurstTimerRef.current);
    likeBurstTimerRef.current = setTimeout(() => setLikeBurst(false), LIKE_BURST_MS);
  }, [onDoubleClickLike]);

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      // On mobile Shorts, WKWebView fires `contextmenu` around ~500ms during a touch hold;
      // keep the hold timer alive instead of opening the desktop right-click menu.
      if (onLongPressMenu) return;
      restorePlaybackRate();
      const rect = event.currentTarget.getBoundingClientRect();
      const menuWidth = 326;
      const menuHeight = 252;
      setContextMenu({
        x: clamp(event.clientX - rect.left, 12, Math.max(12, rect.width - menuWidth - 12)),
        y: clamp(event.clientY - rect.top, 12, Math.max(12, rect.height - menuHeight - 12)),
      });
    },
    [onLongPressMenu, restorePlaybackRate],
  );

  // A Shorts link can't carry a time, so the timed link opens the short as a regular video.
  const getCurrentUrl = useCallback(
    (includeTime: boolean) =>
      includeTime ? youtubeWatchUrl(videoId, videoRef.current?.currentTime ?? 0) : youtubeShortsUrl(videoId),
    [videoId],
  );

  const copyDebugInfo = useCallback(async () => {
    const video = videoRef.current;
    const copied = await copyText(JSON.stringify({
      currentTime: formatTime(video?.currentTime ?? 0),
      duration: formatTime(duration),
      playbackRate,
      selectedQualityId,
      readyState: video?.readyState,
      networkState: video?.networkState,
      resolution: video ? `${video.videoWidth}x${video.videoHeight}` : null,
      captions: captions.length,
    }, null, 2));
    showCopied(getString(copied ? "player_debug_info_copied" : "player_debug_info_copy_failed"));
  }, [captions.length, duration, playbackRate, selectedQualityId, showCopied]);

  const togglePictureInPicture = useCallback(() => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => {});
    } else {
      void video.requestPictureInPicture().catch(() => {});
    }
  }, []);

  const seekTo = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      const audio = audioRef.current;
      if (!video || duration <= 0) return;
      const nextTime = Math.min(duration, Math.max(0, seconds));
      if (dashRef.current && !dashStartedRef.current) {
        pendingSeekRef.current = nextTime;
        return;
      }
      video.currentTime = nextTime;
      if (audio && hasSeparateAudio) {
        lastAudioResyncAtRef.current = performance.now();
        audio.currentTime = nextTime;
        if (!video.paused && !userPausedRef.current) void audio.play().catch(() => {});
      }
    },
    [duration, hasSeparateAudio],
  );

  const seekIntervalSeconds = useAppSettingsStore((state) => Number(state.values[SETTINGS.DOUBLE_TAP_SEEK_SECONDS] ?? 10));
  const qualityNames = useAppSettingsStore((state) => state.values[SETTINGS.PLAYER_QUALITY_NAMES] !== "false");
  useEffect(() => {
    if (!active) return;
    return listenForShortsKeys((action) => {
      const video = videoRef.current;
      if (action.type === "toggle") {
        togglePlayback();
        return true;
      }
      if (!video) return false;
      if (action.type === "seek") {
        seekTo(video.currentTime + action.direction * (Number.isFinite(seekIntervalSeconds) ? seekIntervalSeconds : 10));
        return true;
      }
      if (action.type === "jump") {
        seekTo((duration * action.tenths) / 10);
        return true;
      }
      return false;
    });
  }, [active, duration, seekIntervalSeconds, seekTo, togglePlayback]);

  useEffect(() => {
    if (!active) return;
    const handleExternalSeek = (event: Event) => {
      const detail = (event as CustomEvent<{ time?: number }>).detail;
      if (typeof detail?.time === "number") seekTo(detail.time);
    };
    window.addEventListener("flow-player-seek", handleExternalSeek);
    return () => window.removeEventListener("flow-player-seek", handleExternalSeek);
  }, [active, seekTo]);

  return (
    <div className="relative h-full w-full">
      <video
        ref={videoRef}
        crossOrigin="anonymous"
        poster={poster}
        className={`h-full w-full bg-chrome-black ${fit === "cover" ? "object-cover" : "object-contain"}`}
        playsInline
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.videoWidth && v.videoHeight) {
            setFit(v.videoHeight >= v.videoWidth ? "cover" : "contain");
          }
        }}
        onError={(e) => {
          const v = e.currentTarget;
          if (active && v.error && v.currentSrc) onError?.();
        }}
      />
      <div
        ref={surfaceRef}
        className="absolute inset-0 z-10 cursor-default select-none [-webkit-touch-callout:none]"
        onTouchStart={handleTouchStart}
        onTouchEnd={() => {
          if (onLongPressMenu) restorePlaybackRate();
        }}
        onTouchCancel={() => {
          if (onLongPressMenu) restorePlaybackRate();
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => {
          if (onLongPressMenu && event.pointerType === "touch") return;
          restorePlaybackRate();
        }}
        onPointerCancel={(event) => {
          if (onLongPressMenu && event.pointerType === "touch") return;
          restorePlaybackRate();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "touch") restorePlaybackRate();
        }}
        onClick={handleSurfaceClick}
        onDoubleClick={handleSurfaceDoubleClick}
        onContextMenu={handleContextMenu}
      />
      {active && !hideControls && (
        <div className="absolute start-4 top-4 z-30 flex gap-2">
          <button
            type="button"
            aria-label={getString('shorts_short_settings')}
            onClick={(event) => {
              event.stopPropagation();
              setSettingsOpen((value) => !value);
              setContextMenu(null);
            }}
            className={cx(
              "grid h-10 w-10 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors hover:bg-chrome-black/75",
              settingsOpen && "text-primary",
            )}
          >
            <Settings className={cx("h-5 w-5 transition-transform", settingsOpen && "rotate-90")} />
          </button>
          {captions.length > 0 && (
            <button
              type="button"
              aria-label={getString('shorts_short_captions')}
              onClick={(event) => {
                event.stopPropagation();
                setSettingsOpen(true);
                setSettingsPane("captions");
              }}
              className={cx(
                "grid h-10 w-10 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors hover:bg-chrome-black/75",
                selectedCaptionId !== "off" && "text-primary",
              )}
            >
              <Captions className="h-5 w-5" />
            </button>
          )}
        </div>
      )}
      {settingsOpen && (
        <div
          className="absolute start-4 top-16 z-40 w-[min(82vw,320px)] overflow-hidden rounded-xl border border-chrome-white/10 bg-chrome-popover p-2 text-chrome-white"
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          {settingsPane !== "root" && (
            <button
              type="button"
              onClick={() => setSettingsPane("root")}
              className="mb-1 flex h-10 w-full items-center gap-2 rounded-md px-1 text-start text-sm font-bold hover:bg-chrome-white/10"
            >
              <ChevronLeft className="rtl:-scale-x-100" size={18} />
              {settingsPane === "speed"
                ? getString("player_menu_speed")
                : settingsPane === "quality"
                ? "Quality"
                : settingsPane === "audio"
                ? getString("player_menu_audio")
                : "Subtitles/CC"}
            </button>
          )}

          {settingsPane === "root" && (
            <div className="space-y-1">
              <SettingsRow
                icon={<Gauge size={18} />}
                label={getString('player_menu_speed')}
                value={playbackRate === 1 ? getString("player_menu_speed_normal") : `${playbackRate}x`}
                onClick={() => setSettingsPane("speed")}
              />
              <SettingsRow
                icon={<Monitor size={18} />}
                label={getString('player_menu_quality')}
                value={selectedQualityLabel}
                onClick={() => setSettingsPane("quality")}
              />
              <SettingsRow
                icon={<Captions size={18} />}
                label={getString('player_menu_subtitles')}
                value={selectedCaption ? selectedCaption.label : "Off"}
                onClick={() => setSettingsPane("captions")}
              />
              {audioTracks.length > 1 && hasSeparateAudio && (
                <SettingsRow
                  icon={<AudioLines size={18} />}
                  label={getString("player_menu_audio")}
                  value={selectedAudioTrack?.label ?? getString("player_menu_audio_original")}
                  onClick={() => setSettingsPane("audio")}
                />
              )}
              {onToggleClearScreen && (
                <SettingsRow
                  icon={clearScreen ? <Eye size={18} /> : <EyeOff size={18} />}
                  label={getString((clearScreen ? "ios_shorts_show_overlay" : "ios_shorts_clear_screen") as Parameters<typeof getString>[0])}
                  value=""
                  onClick={() => {
                    setSettingsOpen(false);
                    onToggleClearScreen();
                  }}
                />
              )}
              {eqEditorHosted && (
                <SettingsRow
                  icon={<SlidersHorizontal size={18} />}
                  label={getString("music_equalizer")}
                  value={getString(!eqAvailable ? "eq_state_unavailable" : eqActive ? "eq_state_on" : "eq_state_off")}
                  onClick={() => {
                    setSettingsOpen(false);
                    openEqEditor(true);
                  }}
                />
              )}
            </div>
          )}

          {settingsPane === "audio" && (
            <div className="max-h-64 space-y-1 overflow-y-auto pe-1 select-scrollbar-hidden">
              {audioTracks.map((track) => (
                <MenuChoice
                  key={track.id}
                  checked={selectedAudioTrack?.id === track.id}
                  label={track.label}
                  detail={track.languageCode ?? undefined}
                  onClick={() => {
                    onSelectAudioTrack(track.id);
                    setSettingsPane("root");
                  }}
                />
              ))}
            </div>
          )}

          {settingsPane === "speed" && (
            <div className="max-h-64 space-y-1 overflow-y-auto pe-1 select-scrollbar-hidden">
              {speedSliderEnabled && (
                <div className="rounded-md px-3 py-3 text-sm text-chrome-zinc-100">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold text-chrome-zinc-300">
                    <span>{getString('player_menu_speed_label')}</span>
                    <span className="font-mono text-primary">{playbackRate}x</span>
                  </div>
                  <input
                    aria-label={getString('player_menu_speed')}
                    type="range"
                    min={0.25}
                    max={4}
                    step={0.05}
                    value={playbackRate}
                    onChange={(event) => selectPlaybackRate(Number(event.target.value))}
                    className="h-1 w-full accent-primary"
                  />
                </div>
              )}
              {(speedOptions.length ? speedOptions : DEFAULT_SPEED_OPTIONS).map((speed) => (
                <MenuChoice
                  key={speed}
                  checked={playbackRate === speed}
                  label={speed === 1 ? getString("player_menu_speed_normal") : `${speed}x`}
                  onClick={() => {
                    selectPlaybackRate(speed);
                    setSettingsPane("root");
                  }}
                />
              ))}
            </div>
          )}

          {settingsPane === "quality" && (
            <div className="max-h-64 space-y-1 overflow-y-auto pe-1 select-scrollbar-hidden">
              <MenuChoice
                checked={selectedQualityId === "auto"}
                label={getString('player_menu_quality_auto')}
                onClick={() => {
                  onSelectQuality("auto");
                  setSettingsPane("root");
                  setSettingsOpen(false);
                }}
              />
              {qualities.map((quality) => (
                <MenuChoice
                  key={quality.id}
                  checked={
                    selectedQualityId === quality.id ||
                    selectedQualityId === quality.qualityLabel
                  }
                  label={quality.qualityLabel}
                  mark={qualityNames ? <QualityTierMark tier={qualityTier(variantHeight(quality))} /> : null}
                  detail={quality.isVideoOnly ? "video" : undefined}
                  onClick={() => {
                    onSelectQuality(quality);
                    setSettingsPane("root");
                    setSettingsOpen(false);
                  }}
                />
              ))}
            </div>
          )}

          {settingsPane === "captions" && (
            <div className="max-h-64 space-y-1 overflow-y-auto pe-1 select-scrollbar-hidden">
              <MenuChoice
                checked={selectedCaptionId === "off"}
                label={getString('subscription_notifications_off')}
                onClick={() => {
                  setSelectedCaptionId("off");
                  setSettingsPane("root");
                }}
              />
              {captions.filter((caption) => !caption.isTranslation).map((caption) => (
                <MenuChoice
                  key={caption.id}
                  checked={selectedCaptionId === caption.id}
                  label={caption.label}
                  detail={caption.isAutoGenerated ? "auto" : undefined}
                  onClick={() => {
                    setSelectedCaptionId(caption.id);
                    setSettingsPane("root");
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <ShortSubtitles
        videoRef={videoRef}
        captions={captions}
        selectedCaptionId={selectedCaptionId}
        shouldShowControls={settingsOpen}
        uprightVideo={fit === "cover"}
      />
      {likeBurst && (
        <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center">
          <span className="grid h-20 w-20 animate-ping place-items-center rounded-full bg-chrome-black/60 text-chrome-white [animation-iteration-count:1]">
            <ThumbsUp className="h-10 w-10" fill="currentColor" />
          </span>
        </div>
      )}
      {isBoosting && !speedLocked && (
        <div
          className={cx(
            "pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 rounded-full bg-chrome-black/80 text-chrome-white backdrop-blur-md",
            onLongPressMenu
              ? hideControls
                ? "top-[max(1rem,calc(env(safe-area-inset-top,0px)+12px))] flex items-center gap-2 border border-chrome-white/15 px-4 py-2 text-xs font-semibold shadow-xl"
                : "top-[max(4.25rem,calc(env(safe-area-inset-top,0px)+58px))] flex items-center gap-2 border border-chrome-white/15 px-4 py-2 text-xs font-semibold shadow-xl"
              : "top-8 px-5 py-2 text-sm font-bold",
          )}
          style={onLongPressMenu ? { transform: `translate(-50%, ${Math.round(speedLockProgress * 14)}px)` } : undefined}
        >
          <span className="font-bold tabular-nums">{longPressPlaybackRate}x</span>
          {onLongPressMenu && (
            <>
              <span className="text-chrome-white/40">·</span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-chrome-white/90">
                <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                {getString("ios_shorts_speed_slide_to_lock" as Parameters<typeof getString>[0])}
              </span>
            </>
          )}
        </div>
      )}
      {active && speedLocked && longPressPlaybackRate !== null && (
        <button
          type="button"
          aria-label={getString("ios_shorts_speed_unlock" as Parameters<typeof getString>[0], longPressPlaybackRate)}
          onClick={(event) => {
            event.stopPropagation();
            unlockSpeed();
          }}
          className={cx(
            "absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-chrome-white/20 bg-chrome-black/75 px-3.5 py-1.5 text-xs font-semibold text-chrome-white shadow-xl backdrop-blur-md transition-transform active:scale-95",
            hideControls
              ? "top-[max(1rem,calc(env(safe-area-inset-top,0px)+12px))]"
              : "top-[max(4.25rem,calc(env(safe-area-inset-top,0px)+58px))]",
          )}
        >
          <Lock className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="tabular-nums">{longPressPlaybackRate}x</span>
          <span className="text-chrome-white/75">{getString("ios_shorts_speed_locked" as Parameters<typeof getString>[0])}</span>
          <X className="ms-0.5 h-3.5 w-3.5 shrink-0 text-chrome-white/70" />
        </button>
      )}
      {userPaused && (
        <button
          type="button"
          aria-label={getString('download_play')}
          onClick={togglePlayback}
          className="absolute inset-0 z-20 grid place-items-center bg-chrome-black/10 text-chrome-white"
        >
          <span className="grid h-16 w-16 place-items-center rounded-full bg-chrome-black/80">
            <Play className="ms-1 h-8 w-8" fill="currentColor" />
          </span>
        </button>
      )}
      {active && !hideControls && duration > 0 && (
        <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-chrome-black/55 to-transparent px-3 pb-2 pt-6">
          <ShortScrubber
            videoRef={videoRef}
            duration={duration}
            onSeek={seekTo}
            variant="edge"
            ariaLabel={getString('shorts_seek_short')}
          />
        </div>
      )}
      {contextMenu && (
        <div
          className="absolute z-50 w-[306px] overflow-hidden rounded-xl border border-chrome-white/10 bg-background p-2 text-chrome-white"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <ContextMenuButton
            icon={<Pause size={20} />}
            label={userPaused ? "Play" : "Pause"}
            onClick={() => {
              togglePlayback();
              setContextMenu(null);
            }}
          />
          {/* WebKitGTK has no picture-in-picture, so the item would do nothing on Linux. */}
          {document.pictureInPictureEnabled && (
            <ContextMenuButton
              icon={<PictureInPicture2 size={20} />}
              label={getString('player_menu_miniplayer')}
              onClick={() => {
                togglePictureInPicture();
                setContextMenu(null);
              }}
            />
          )}
          <ContextMenuButton
            icon={<Link size={20} />}
            label={getString('player_menu_copy_url')}
            onClick={() => {
              void copyText(getCurrentUrl(false)).then((copied) => showCopied(getString(copied ? "player_video_url_copied" : "player_url_copy_failed")));
              setContextMenu(null);
            }}
          />
          <ContextMenuButton
            icon={<Link size={20} />}
            label={getString('player_menu_copy_url_at_time')}
            onClick={() => {
              void copyText(getCurrentUrl(true)).then((copied) => showCopied(getString(copied ? "player_timed_url_copied" : "player_url_copy_failed")));
              setContextMenu(null);
            }}
          />
          <ContextMenuButton
            icon={<Bug size={20} />}
            label={getString('player_menu_copy_debug')}
            onClick={() => {
              void copyDebugInfo();
              setContextMenu(null);
            }}
          />
          <ContextMenuButton
            icon={<Info size={20} />}
            label={getString('player_menu_stats')}
            onClick={() => {
              setStatsVisible((value) => !value);
              setContextMenu(null);
            }}
          />
        </div>
      )}
      {copiedLabel && (
        <div className="pointer-events-none absolute left-1/2 top-8 z-50 -translate-x-1/2 rounded-full bg-chrome-black/85 px-4 py-2 text-xs font-bold text-chrome-white">
          {copiedLabel}
        </div>
      )}
      {statsVisible && (
        <ShortStats
          videoRef={videoRef}
          duration={duration}
          playbackRate={playbackRate}
          qualityLabel={selectedQualityLabel}
          mimeType={selectedVariant?.mimeType}
          bitrate={selectedVariant?.bitrate}
          captionCount={captions.length}
          compact
          className="end-4 top-16"
        />
      )}
      <audio ref={audioRef} crossOrigin="anonymous" preload="auto" />
    </div>
  );
}

function SettingsRow({
  icon,
  label,
  value,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-11 w-full items-center gap-3 rounded-md px-3 text-start text-sm text-chrome-zinc-100 transition-colors hover:bg-chrome-white/10"
    >
      <span className="grid h-7 w-7 place-items-center text-chrome-zinc-300">{icon}</span>
      <span className="min-w-0 flex-1 font-medium">{label}</span>
      <span className="max-w-[44%] truncate text-end text-chrome-zinc-300">{value}</span>
    </button>
  );
}

function MenuChoice({
  checked,
  label,
  mark = null,
  detail,
  onClick,
}: {
  checked: boolean;
  label: string;
  mark?: ReactNode;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-10 w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-sm font-medium text-chrome-zinc-100 hover:bg-chrome-white/10"
    >
      <span className="min-w-0 truncate text-start">
        {label}
        {mark}
        {detail && <span className="ms-1 text-xs text-chrome-zinc-400">{detail}</span>}
      </span>
      {checked && <Check size={17} />}
    </button>
  );
}

function ContextMenuButton({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="flex h-11 w-full items-center gap-4 rounded-lg px-3 text-start text-sm font-bold text-chrome-zinc-100 transition-colors hover:bg-chrome-white/10"
      onClick={onClick}
    >
      <span className="grid h-7 w-7 place-items-center text-chrome-zinc-300">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}
