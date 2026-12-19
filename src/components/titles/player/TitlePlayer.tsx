import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, CircleAlert, Clapperboard, Loader2, SkipForward } from "lucide-react";
import type { SkipMark } from "../../../lib/api/titles";

import { resolveStreams } from "../../../lib/api/mediaExt";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { setMediaSpeed } from "../../../lib/setMediaSpeed";
import { SETTINGS } from "../../../lib/settings/schema";
import { keyBelongsToTarget } from "../../../lib/shortcuts/target";
import { useSearchOptions } from "../../../lib/titles/useSearchOptions";
import { useControlsAutoHide } from "../../../lib/titles/useControlsAutoHide";
import { useTitleFullscreen } from "../../../lib/titles/useTitleFullscreen";
import { useTitlePlayback, type TitlePlaybackError } from "../../../lib/titles/useTitlePlayback";
import { useTitleProgressSink } from "../../../lib/titles/useTitleProgressSink";
import { autoChoice, choicesByLanguage, useExternalSubtitles } from "../../../lib/titles/useExternalSubtitles";
import { useLocalTitleSubtitles } from "../../../lib/titles/useLocalTitleSubtitles";
import { useSubtitleFileDrop } from "../../../lib/localSubtitles";
import { languageLabel } from "../../../lib/titles/searchFilters";
import type { SubtitleChoice } from "../../../lib/api/mediaExt";
import { useUiStore } from "../../../store/useUiStore";
import { useTitleVideoState } from "../../../lib/titles/useTitleVideoState";
import { parseEpisodeId } from "../../../lib/titleId";
import { useBoolPref } from "../../../lib/usePreference";
import { videoPlayerKeyAction } from "../../../lib/videoPlayerKeys";
import { useVideoZoom } from "../../../lib/player/useVideoZoom";
import { PAN_KEY_STEPS, ZOOM_STEP } from "../../../lib/player/videoZoom";
import { useSeekFeedback } from "../../../lib/useSeekFeedback";
import { useVolumeFeedback } from "../../../lib/useVolumeFeedback";
import { wheelVolumeChange } from "../../../lib/wheelVolume";
import { titleDebugInfo } from "../../../lib/titles/titleDebugInfo";
import { useAppSettingsStore } from "../../../store/useAppSettingsStore";
import { useTitlePlayerStore, type TitlePlayback } from "../../../store/useTitlePlayerStore";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { useTitleWatchStore } from "../../../store/useTitleWatchStore";
import { Button } from "../../ui/Button";
import { AmbientGlow } from "../../player/AmbientGlow";
import { useAmbientSettings } from "../../../lib/ambient/useAmbientSettings";
import { useCueAdjust } from "../../../lib/titles/cueAdjust";
import { SlowStartNotice } from "./SlowStartNotice";
import { TitleSourcePane } from "./TitleSourcePane";
import { extraTrackIndex, OWN_AUDIO, startingExtraTrack, withExtraAudio } from "../../../lib/titles/extraAudio";
import { useExtraAudio } from "../../../lib/titles/useExtraAudio";
import { PlayerDownloadButton } from "../downloads/PlayerDownloadButton";
import { useOpenTitleDownload } from "../../../lib/titles/useOpenTitleDownload";
import { formatBytes } from "../../../lib/downloadOptions";
import { savedTitleOf, useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";
import { joinIsolated } from "../../../lib/direction";
import { cueCss } from "../../../lib/titles/cueStyle";
import { activeMark, useSkipMarks } from "../../../lib/titles/skipMarks";
import { usePlayerStore } from "../../../store/usePlayerStore";
import { EpisodePanel } from "./EpisodePanel";
import { TitleGestures } from "./TitleGestures";
import { TitlePlayerControls } from "./TitlePlayerControls";
import type { TitleSettingsPane } from "./TitleSettingsMenu";
import { stepSpeed, useTitleSpeeds } from "../../../lib/titles/titleSpeeds";
import { creditScenes, stayForScenes } from "../../../lib/titles/creditScenes";
import { useMovie } from "../../../lib/titles/useTitles";

const ERROR_COPY: Record<TitlePlaybackError, { title: StringKey; body: StringKey }> = {
  network: { title: "titles_player_error_network_title", body: "titles_player_error_network_body" },
  decode: { title: "titles_player_error_decode_title", body: "titles_player_error_decode_body" },
};
/** Past this share of the runtime the next episode's sources are asked in the background. */
const PREFETCH_SHARE = 0.9;
const NEXT_COUNTDOWN_SEC = 10;
const SWITCHED_NOTICE_MS = 4_000;
const VOLUME_STEP = 0.05;

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function PlaybackError({ kind, onRetry, onClose }: { kind: TitlePlaybackError; onRetry: () => void; onClose: () => void }) {
  const copy = ERROR_COPY[kind];
  return (
    <div role="alert" className="absolute inset-0 z-30 grid place-items-center bg-chrome-black/80 p-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <CircleAlert className="h-10 w-10 text-chrome-white/70" />
        <p className="font-bold text-chrome-white">{getString(copy.title)}</p>
        <p className="text-sm text-chrome-white/70">{getString(copy.body)}</p>
        <div className="mt-2 flex gap-2">
          {kind === "network" ? <Button type="button" onClick={onRetry}>{getString("retry")}</Button> : null}
          <Button type="button" variant="tonal" onClick={onClose}>{getString("titles_player_close")}</Button>
        </div>
      </div>
    </div>
  );
}

function NextEpisodeCard({ detail, countdown, onPlay, onCancel }: { detail: string | null; countdown: number | null; onPlay: () => void; onCancel: () => void }) {
  return (
    <div className="absolute bottom-24 end-6 z-30 flex max-w-xs flex-col gap-3 rounded-2xl bg-chrome-black/85 p-4">
      <div className="min-w-0">
        <p className="text-xs text-chrome-white/60">{getString("titles_player_next_episode")}</p>
        {detail ? <p dir="auto" className="truncate text-sm font-medium text-chrome-white">{detail}</p> : null}
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={onPlay}>
          <SkipForward size={14} />
          {countdown !== null ? getString("titles_player_next_in", countdown) : getString("titles_player_play_next")}
        </Button>
        <Button type="button" size="sm" variant="tonal" onClick={onCancel}>{getString("cancel")}</Button>
      </div>
    </div>
  );
}

const SKIP_LABEL = { intro: "titles_skip_intro", recap: "titles_skip_recap", credits: "titles_skip_credits" } as const;
const SKIPPED_NOTICE_MS = 4_000;

/** Floats over the video like the SponsorBlock skip button. */
function SkipButton({ mark, onSkip }: { mark: SkipMark; onSkip: () => void }) {
  return (
    <button
      type="button"
      onClick={onSkip}
      className="absolute bottom-24 end-6 z-30 flex items-center gap-1.5 rounded-full border border-chrome-toast-border bg-chrome-toast/95 px-4 py-2 text-sm font-semibold text-chrome-neutral-100 shadow-2xl transition-colors duration-200 ease-out hover:bg-chrome-popover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {getString(SKIP_LABEL[mark.kind])}
      <SkipForward size={16} fill="currentColor" />
    </button>
  );
}

/** The YouTube player's buffering spinner. */
function BufferingSpinner() {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-chrome-black/15">
      <svg className="h-12 w-12 animate-spin text-chrome-white" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
        <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
      </svg>
    </div>
  );
}

/**
 * The Movies & TV player (host-changes Y14): its own element, store, retry policy and progress
 * sink, with controls laid out like the YouTube player's. A stream that fails falls back to the next
 * ranked one before any error is shown.
 */
export function TitlePlayer({ playback }: { playback: TitlePlayback }) {
  const closePlayer = useTitlePlayerStore((s) => s.close);
  const fallback = useTitlePlayerStore((s) => s.fallback);
  const fellBack = useTitlePlayerStore((s) => s.fellBack);
  const volume = useTitlePlayerStore((s) => s.volume);
  const muted = useTitlePlayerStore((s) => s.muted);
  const speed = useTitlePlayerStore((s) => s.speed);
  const dismiss = useTitleWatchStore((s) => s.dismiss);
  const watch = useTitleWatchStore((s) => s.watch);
  const search = useSearchOptions();
  const [autoplay] = useBoolPref(SETTINGS.TITLES_AUTOPLAY_BEST, true);
  const seekStep = Math.min(30, Math.max(5, Number(useAppSettingsStore((s) => s.values[SETTINGS.DOUBLE_TAP_SEEK_SECONDS]) || 10)));
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  videoRef.current = video;
  const frameRef = useRef<HTMLDivElement | null>(null);
  const speedOptions = useTitleSpeeds().options;
  const zoom = useVideoZoom({ videoRef, frameRef, enabled: true, videoFit: "fit", resetKey: playback.mediaId });
  // The YouTube player's look: ambient light in the bars around the picture, and its caption style.
  const ambient = useAmbientSettings();
  const captionStyle = usePlayerStore((s) => s.subtitleStyle);
  const [ambientSwitch, setAmbientSwitch] = useBoolPref(SETTINGS.AMBIENT_MODE_ENABLED);
  // Seconds the subtitles are moved; for this movie or episode only.
  const [subtitleOffset, setSubtitleOffset] = useState(0);
  // An extension's extra audio track (G29) plays from the start when it is the wanted language.
  const startingExtra = useMemo(() => startingExtraTrack(playback.stream, playback.audioLang), [playback.stream, playback.audioLang]);
  const [extra, setExtra] = useState<number | null>(startingExtra);
  useEffect(() => setExtra(startingExtra), [startingExtra]);
  const extraActive = useExtraAudio(video, extra !== null ? (playback.stream.audioTracks[extra]?.url ?? null) : null, { volume, muted });
  const { error, retry, giveUp, slow, tracks: streamTracks, setAudio: setStreamAudio, setSubtitle, qualities, setQuality, position } = useTitlePlayback(video, playback.stream, playback.startAtSec, {
    heard: startingExtra !== null ? (playback.stream.audioTracks[startingExtra]?.lang ?? null) : null,
    audio: playback.audioLang,
    subtitles: playback.subtitleLang,
    maxHeight: search.maxHeight,
  });
  const tracks = useMemo(() => withExtraAudio(streamTracks, playback.stream, extra), [streamTracks, playback.stream, extra]);
  const setAudio = useCallback(
    (id: string) => {
      const index = extraTrackIndex(id);
      setExtra(index);
      if (index === null && id !== OWN_AUDIO) setStreamAudio(id);
    },
    [setStreamAudio],
  );
  const state = useTitleVideoState(video);
  const { fullscreen, toggle: toggleFullscreen } = useTitleFullscreen();
  const [menu, setMenu] = useState<{ open: boolean; pane: TitleSettingsPane }>({ open: false, pane: "root" });
  const [scrubbing, setScrubbing] = useState(false);
  const episode = parseEpisodeId(playback.mediaId);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const controls = useControlsAutoHide(!state.playing || menu.open || scrubbing || episodesOpen);
  const revealControls = controls.reveal;
  const [switching, setSwitching] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [showSwitched, setShowSwitched] = useState(fellBack > 0);
  const [ended, setEnded] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [skipsOn] = useBoolPref(SETTINGS.TITLES_SKIPS, true);
  const [autoSkip] = useBoolPref(SETTINGS.TITLES_AUTO_SKIP, false);
  const marks = useSkipMarks(playback.mediaId, state.duration, skipsOn, playback.saved?.skips);
  const openDownload = useOpenTitleDownload();
  const savedCopy = useTitleDownloadsStore((s) => savedTitleOf(s.saved, playback.mediaId));
  const mark = activeMark(marks, state.currentTime * 1000, state.duration * 1000);
  // A movie with a scene in or after its credits says so instead of offering to skip them.
  const movieDetails = useMovie(playback.kind === "movie" ? playback.tmdb : null).data;
  const scenes = movieDetails ? creditScenes(movieDetails.keywords) : null;
  // Marks already skipped or turned down by Undo, so they don't skip again.
  const handled = useRef(new Set<SkipMark>());
  const [skipped, setSkipped] = useState<{ mark: SkipMark; from: number } | null>(null);
  const prefetched = useRef(false);
  const lastSubtitle = useRef<string | null>(null);
  const { kind, tmdb } = playback;
  const reloadProgress = useCallback(() => {
    const titles = useTitlesStore.getState();
    void titles.loadProgress(kind, tmdb);
    // Playing moves the title's status (Plan to watch to Watching, the end to Completed).
    if (titles.libraryLoaded) void titles.loadLibrary();
    // The shelf may have read before the last save landed.
    if (titles.continueItems) void titles.loadContinue();
  }, [kind, tmdb]);
  useTitleProgressSink(video, playback.mediaId, position, reloadProgress);
  useCueAdjust(video, subtitleOffset, captionStyle.bottomOffset, tracks.subtitleId);

  const close = useCallback(() => {
    closePlayer();
    dismiss();
  }, [closePlayer, dismiss]);

  const playNext = useCallback(() => {
    const next = playback.next;
    if (!next) return;
    closePlayer();
    watch(next);
  }, [playback.next, closePlayer, watch]);

  const playEpisode = useCallback(
    (season: number, picked: { id: string; number: number; name: string }) => {
      closePlayer();
      watch({
        mediaId: picked.id,
        kind: "tv",
        tmdb: playback.tmdb,
        title: playback.title,
        detail: getString("titles_episode_detail", season, picked.number, picked.name || getString("titles_episode_number", picked.number)),
        episode: { season, number: picked.number },
      });
    },
    [closePlayer, watch, playback.tmdb, playback.title],
  );

  const togglePlay = useCallback(() => {
    if (!video) return;
    if (video.paused || video.ended) void video.play().catch(() => undefined);
    else video.pause();
  }, [video]);

  const seek = useCallback(
    (time: number) => {
      if (video) video.currentTime = Math.min(Math.max(0, time), Number.isFinite(video.duration) ? video.duration : time);
    },
    [video],
  );

  const skip = useCallback(
    (target: SkipMark) => {
      handled.current.add(target);
      seek((target.endMs ?? state.duration * 1000) / 1000);
    },
    [seek, state.duration],
  );
  useEffect(() => {
    if (!mark || handled.current.has(mark)) return;
    // Credits bring the next episode's card, as the end of the episode would.
    if (mark.kind === "credits" && playback.next) {
      handled.current.add(mark);
      setEnded(true);
      return;
    }
    if (autoSkip && mark.kind !== "credits") {
      const from = state.currentTime;
      skip(mark);
      setSkipped({ mark, from });
    }
  }, [mark, autoSkip, playback.next, skip, state.currentTime]);
  useEffect(() => {
    if (!skipped) return;
    const timer = window.setTimeout(() => setSkipped(null), SKIPPED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [skipped]);

  const { feedback: seekFeedback, show: showSeekFeedback } = useSeekFeedback();
  const { feedback: volumeFeedback, show: showVolumeFeedback } = useVolumeFeedback();
  const seekBy = useCallback(
    (delta: number) => {
      if (!video) return;
      seek(video.currentTime + delta);
      showSeekFeedback(delta > 0 ? "forward" : "backward", Math.abs(delta));
    },
    [video, seek, showSeekFeedback],
  );
  const wheelVolume = useCallback(
    (step: -1 | 1) => {
      const store = useTitlePlayerStore.getState();
      const change = wheelVolumeChange(store.volume, store.muted, step);
      if (change.unmute) store.setMuted(false);
      if (change.volume !== undefined) store.setVolume(change.volume);
      showVolumeFeedback(change.volume ?? store.volume, change.unmute ? false : store.muted);
    },
    [showVolumeFeedback],
  );
  const [loop, setLoop] = useState(false);
  useEffect(() => {
    if (video) video.loop = loop;
  }, [video, loop]);
  // While the right-click menu is open, Escape closes it rather than the player.
  const contextMenuOpen = useRef(false);
  const onContextMenuChange = useCallback((open: boolean) => {
    contextMenuOpen.current = open;
  }, []);

  const togglePip = useCallback(() => {
    if (!video) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    else void video.requestPictureInPicture().catch(() => undefined);
  }, [video]);

  const [openSubtitles] = useBoolPref(SETTINGS.TITLES_OPENSUBTITLES, true);
  const external = useExternalSubtitles(playback.mediaId, openSubtitles);
  // A fetched file becomes a track on the next render; it is picked once its element exists.
  const [pendingSide, setPendingSide] = useState<number | null>(null);
  const autoTried = useRef(false);
  const chooseExternal = useCallback(
    async (choice: SubtitleChoice) => {
      const index = await external.open(choice);
      if (index < 0) {
        useUiStore.getState().showToast({ variant: "error", message: getString("titles_player_subtitle_failed") });
        return;
      }
      setPendingSide(playback.stream.subtitles.length + index);
    },
    [external, playback.stream.subtitles.length],
  );
  // Files the viewer added: one added now turns on, a restored one only while nothing else is on.
  const [pendingLocal, setPendingLocal] = useState<string | null>(null);
  const subtitleOn = useRef(false);
  subtitleOn.current = tracks.subtitleId !== null;
  const local = useLocalTitleSubtitles(playback.mediaId, (url, fresh) => {
    if (fresh || !subtitleOn.current) setPendingLocal(url);
  });
  useSubtitleFileDrop(frameRef, playback.mediaId);
  useEffect(() => {
    if (pendingLocal === null || !video) return;
    const index = Array.from(video.querySelectorAll("track")).findIndex((track) => track.getAttribute("src") === pendingLocal);
    if (index < 0) return;
    setPendingLocal(null);
    setSubtitle(`x${index}`);
  }, [pendingLocal, video, local.opened, setSubtitle]);
  useEffect(() => {
    if (pendingSide === null || !video || video.querySelectorAll("track").length <= pendingSide) return;
    setPendingSide(null);
    setSubtitle(`x${pendingSide}`);
  }, [pendingSide, video, external.opened, setSubtitle]);
  // Under foreign audio with nothing in the viewer's language, the best match turns on by itself.
  useEffect(() => {
    if (autoTried.current || !state.playing || external.choices.length === 0) return;
    autoTried.current = true;
    const audio = tracks.audio.find((t) => t.id === tracks.audioId)?.lang ?? playback.stream.audioLangs[0] ?? null;
    const pick = autoChoice(external.choices, playback.subtitleLang, audio, tracks.subtitles.map((t) => t.lang), tracks.subtitleId !== null);
    if (pick) void chooseExternal(pick);
  }, [state.playing, external.choices, tracks, playback.subtitleLang, playback.stream.audioLangs, chooseExternal]);

  useEffect(() => {
    if (tracks.subtitleId) lastSubtitle.current = tracks.subtitleId;
  }, [tracks.subtitleId]);
  const toggleSubtitles = useCallback(() => {
    setSubtitle(tracks.subtitleId ? null : (lastSubtitle.current ?? tracks.subtitles[0]?.id ?? null));
  }, [setSubtitle, tracks.subtitleId, tracks.subtitles]);

  useEffect(() => {
    if (!video) return;
    video.volume = volume;
    // The extra track carries the sound; the video's own audio stays silent under it.
    video.muted = muted || extraActive;
    setMediaSpeed(video, speed);
  }, [video, volume, muted, speed, extraActive]);

  // The YouTube player's keys and the viewer's own bindings, taken before the YouTube player sees
  // them: it may still be loaded behind this one.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (keyBelongsToTarget(event.target, event.key)) return;
      // G and H move the subtitles earlier and later, as in VLC.
      if ((event.key === "g" || event.key === "h") && !event.ctrlKey && !event.metaKey && !event.altKey) {
        setSubtitleOffset((offset) => Math.round((offset + (event.key === "h" ? 0.1 : -0.1)) * 10) / 10);
        event.preventDefault();
        event.stopPropagation();
        revealControls();
        return;
      }
      if (episode && (event.key === "e" || event.key === "E") && !event.ctrlKey && !event.metaKey && !event.altKey) {
        setEpisodesOpen((open) => !open);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const store = useTitlePlayerStore.getState();
      const action = videoPlayerKeyAction(event);
      if (!action || (action.kind === "exit-fullscreen" && contextMenuOpen.current)) return;
      switch (action.kind) {
        case "toggle-play":
          togglePlay();
          break;
        case "seek-back":
          seekBy(-seekStep);
          break;
        case "seek-forward":
          seekBy(seekStep);
          break;
        case "seek-start":
          seek(0);
          break;
        case "seek-end":
          seek(video?.duration ?? 0);
          break;
        case "seek-to-fraction":
          seek((video?.duration ?? 0) * action.fraction);
          break;
        case "volume-up": {
          const raised = Math.min(1, store.volume + VOLUME_STEP);
          store.setVolume(raised);
          store.setMuted(false);
          showVolumeFeedback(raised, false);
          break;
        }
        case "volume-down": {
          const lowered = Math.max(0, store.volume - VOLUME_STEP);
          store.setVolume(lowered);
          showVolumeFeedback(lowered, store.muted);
          break;
        }
        case "toggle-mute":
          store.setMuted(!store.muted);
          showVolumeFeedback(store.volume, !store.muted);
          break;
        case "toggle-fullscreen":
          toggleFullscreen();
          break;
        case "exit-fullscreen":
          if (episodesOpen) setEpisodesOpen(false);
          else if (menu.open) setMenu({ open: false, pane: "root" });
          else if (fullscreen) toggleFullscreen();
          else close();
          break;
        case "toggle-captions":
          toggleSubtitles();
          break;
        case "toggle-pip":
          togglePip();
          break;
        case "next":
          playNext();
          break;
        case "slower":
        case "faster": {
          const next = stepSpeed(speedOptions, store.speed, action.kind === "faster" ? 1 : -1);
          if (next !== null) store.setSpeed(next);
          break;
        }
        case "normal-speed":
          store.setSpeed(1);
          break;
        case "zoom-in":
          zoom.zoomBy(ZOOM_STEP);
          break;
        case "zoom-out":
          zoom.zoomBy(1 / ZOOM_STEP);
          break;
        case "zoom-reset":
          zoom.reset();
          break;
        case "look": {
          const steps = PAN_KEY_STEPS[action.key];
          if (steps) zoom.panStep(steps[0], steps[1]);
          break;
        }
        default:
          // The YouTube player's other keys mean nothing here, and mustn't reach it either.
          break;
      }
      event.preventDefault();
      event.stopPropagation();
      revealControls();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [video, zoom, speedOptions, seek, seekBy, showVolumeFeedback, seekStep, togglePlay, toggleFullscreen, fullscreen, close, toggleSubtitles, togglePip, playNext, menu.open, revealControls, episode, episodesOpen]);

  // A failed stream gives way to the next ranked one; the player remounts on the new stream.
  useEffect(() => {
    if (!error || switching || exhausted) return;
    setSwitching(true);
    // Before the stream reached its start, the viewer's place is still that start, not 0.
    void fallback(position.current.sec, error.detail).then((switched) => {
      if (!switched) {
        setExhausted(true);
        setSwitching(false);
      }
    });
  }, [error, switching, exhausted, fallback, position]);

  useEffect(() => {
    if (!showSwitched) return;
    const timer = window.setTimeout(() => setShowSwitched(false), SWITCHED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [showSwitched]);

  useEffect(() => {
    if (!video || !playback.next) return;
    const next = playback.next;
    const onTime = () => {
      if (prefetched.current || !Number.isFinite(video.duration) || video.currentTime < video.duration * PREFETCH_SHARE) return;
      prefetched.current = true;
      // Fills the sources' cache, so the next episode's picker answers at once.
      void resolveStreams(next.mediaId, search, () => undefined).catch(() => undefined);
    };
    const onEnded = () => {
      setEnded(true);
      if (autoplay) setCountdown(NEXT_COUNTDOWN_SEC);
    };
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("ended", onEnded);
    };
  }, [video, playback.next, search, autoplay]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      playNext();
      return;
    }
    const timer = window.setTimeout(() => setCountdown(countdown - 1), 1_000);
    return () => window.clearTimeout(timer);
  }, [countdown, playNext]);

  const canPip = typeof document !== "undefined" && document.pictureInPictureEnabled;
  const toggleLoop = useCallback(() => setLoop((on) => !on), []);
  const toggleEpisodes = useCallback(() => setEpisodesOpen((open) => !open), []);
  const closeMenu = useCallback(() => setMenu({ open: false, pane: "root" }), []);
  const openSources = useCallback(() => setMenu({ open: true, pane: "source" }), []);
  const sourceLabel = playback.saved
    ? getString("titles_download_source_saved")
    : playback.localFile
      ? getString("titles_local_file_source")
      : (playback.sources.streams.find((s) => playback.sources.resolveId === playback.resolveId && s.id === playback.streamId)?.label ?? playback.stream.label);
  const debugInfo = useCallback(
    () =>
      titleDebugInfo({
        title: playback.title,
        detail: playback.detail,
        mediaId: playback.mediaId,
        source: sourceLabel,
        speed: useTitlePlayerStore.getState().speed,
        video: videoRef.current,
      }),
    [playback.title, playback.detail, playback.mediaId, sourceLabel],
  );
  const fade = cx("transition-opacity duration-200", controls.shown ? "opacity-100" : "opacity-0");
  return (
    <div
      ref={frameRef}
      role="dialog"
      aria-modal="true"
      aria-label={playback.title}
      onPointerMove={controls.reveal}
      onPointerLeave={controls.hide}
      className={cx("fixed inset-0 z-[70] overflow-hidden bg-chrome-black", !controls.shown && "cursor-none")}
    >
      <style>{cueCss(".title-player-video", captionStyle)}</style>
      {ambient.enabled ? <AmbientGlow videoRef={videoRef} intensity={ambient.intensity} spread={false} /> : null}
      {/* Player chrome stays left to right in every language, like the main player. */}
      <video
        ref={setVideo}
        dir="ltr"
        autoPlay
        playsInline
        crossOrigin="anonymous"
        className={cx("title-player-video absolute inset-0 h-full w-full", ambient.enabled ? "bg-transparent" : "bg-chrome-black")}
      >
        {playback.stream.subtitles.map((subtitle, index) => (
          <track
            key={subtitle.url}
            kind="subtitles"
            src={subtitle.url}
            srcLang={subtitle.lang ?? undefined}
            label={subtitle.label ?? subtitle.lang ?? getString("titles_player_subtitle_number", index + 1)}
            data-forced={subtitle.forced}
          />
        ))}
        {external.opened.map((subtitle) => (
          <track
            key={subtitle.url}
            kind="subtitles"
            src={subtitle.url}
            srcLang={subtitle.lang ?? undefined}
            label={getString("titles_player_opensubtitles_track", subtitle.lang ? languageLabel(subtitle.lang) : "?")}
          />
        ))}
        {local.opened.map((subtitle) => (
          <track key={subtitle.url} kind="subtitles" src={subtitle.url} label={subtitle.name} data-file={subtitle.path} />
        ))}
      </video>
      <TitleGestures
        videoRef={videoRef}
        frameName={joinIsolated([playback.title, playback.detail])}
        playing={state.playing}
        seekStep={seekStep}
        seekFeedback={seekFeedback}
        volumeFeedback={volumeFeedback}
        seekBy={seekBy}
        onWheelVolume={wheelVolume}
        loop={loop}
        onToggleLoop={toggleLoop}
        onTogglePlay={togglePlay}
        onToggleFullscreen={toggleFullscreen}
        onTogglePip={canPip ? togglePip : null}
        onRevealControls={revealControls}
        settingsOpen={menu.open}
        onCloseSettings={closeMenu}
        onSwitchSource={playback.saved || playback.localFile ? null : openSources}
        onEpisodes={episode ? toggleEpisodes : null}
        debugInfo={debugInfo}
        zoom={zoom}
        onContextMenuChange={onContextMenuChange}
      />

      <div className={cx("pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-chrome-black/60 to-transparent px-3 pb-10 pt-3 sm:px-5", fade)}>
        <div className={cx("flex items-center gap-3", controls.shown && "pointer-events-auto")}>
          <button
            type="button"
            onClick={close}
            aria-label={getString("titles_player_close")}
            title={getString("titles_player_close")}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-white transition-colors duration-200 ease-out hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ChevronLeft className="h-6 w-6 rtl:-scale-x-100" />
          </button>
          <div className="min-w-0">
            <p dir="auto" className="truncate text-base font-bold text-chrome-white">{playback.title}</p>
            {playback.detail ? <p dir="auto" className="truncate text-xs text-chrome-white/70">{playback.detail}</p> : null}
          </div>
        </div>
      </div>

      {state.waiting && !error && !switching ? <BufferingSpinner /> : null}
      {slow && !error && !switching ? <SlowStartNotice slow={slow} onTryAnother={giveUp} /> : null}
      {showSwitched ? (
        <p role="status" className="absolute left-1/2 top-16 z-30 -translate-x-1/2 rounded-full bg-chrome-black/80 px-3.5 py-1 text-xs font-medium text-chrome-white">
          {getString("titles_player_switched")}
        </p>
      ) : null}

      <TitlePlayerControls
        shown={controls.shown}
        state={state}
        marks={marks}
        onTogglePlay={togglePlay}
        onSeek={seek}
        onScrubbing={setScrubbing}
        seekStep={seekStep}
        volume={volume}
        muted={muted}
        onVolume={(value) => {
          useTitlePlayerStore.getState().setVolume(value);
        }}
        onToggleMute={() => useTitlePlayerStore.getState().setMuted(!muted)}
        onNext={playback.next ? playNext : null}
        onEpisodes={episode ? toggleEpisodes : null}
        episodesOpen={episodesOpen}
        fullscreen={fullscreen}
        onToggleFullscreen={toggleFullscreen}
        onTogglePip={canPip ? togglePip : null}
        qualities={qualities}
        onQuality={setQuality}
        tracks={tracks}
        onAudio={setAudio}
        onSubtitle={setSubtitle}
        ambient={ambientSwitch}
        onAmbient={setAmbientSwitch}
        subtitleOffset={subtitleOffset}
        onSubtitleOffset={setSubtitleOffset}
        source={{
          label: sourceLabel,
          pane: (
            <TitleSourcePane
              sources={playback.sources}
              current={playback}
              onPick={(streamId) => useTitlePlayerStore.getState().switchStream(streamId, position.current.sec)}
              onSearchAgain={() => useTitlePlayerStore.getState().searchAgain()}
              saved={
                playback.saved
                  ? {
                      detail: joinIsolated([
                        playback.stream.height ? getString("titles_quality_height", playback.stream.height) : null,
                        formatBytes(savedCopy?.sizeBytes),
                        playback.saved.source,
                      ]),
                    }
                  : playback.localFile
                    ? {
                        label: getString("titles_local_file_source"),
                        file: true,
                        detail: joinIsolated([
                          playback.localFile.fileName,
                          playback.stream.height ? getString("titles_quality_height", playback.stream.height) : null,
                          formatBytes(playback.localFile.sizeBytes),
                        ]),
                      }
                    : null
              }
            />
          ),
        }}
        download={
          playback.saved || playback.localFile ? null : (
            <PlayerDownloadButton
              mediaId={playback.mediaId}
              onDownload={() =>
                openDownload(
                  playback.mediaId,
                  playback.tmdb,
                  { resolveId: playback.resolveId, streamId: playback.streamId },
                  tracks.audio.find((t) => t.id === tracks.audioId)?.lang ?? playback.stream.audioLangs[0] ?? null,
                )
              }
            />
          )
        }
        external={choicesByLanguage(external.choices, playback.subtitleLang)}
        onExternal={(choice) => void chooseExternal(choice)}
        subtitleFiles={{ for: playback.mediaId, missing: local.missing }}
        speed={speed}
        onSpeed={(value) => useTitlePlayerStore.getState().setSpeed(value)}
        menu={menu}
        onMenu={setMenu}
      />

      {episode && episodesOpen ? (
        <EpisodePanel show={episode.show} season={episode.season} episode={episode.episode} onPick={playEpisode} onClose={() => setEpisodesOpen(false)} />
      ) : null}
      {switching && !exhausted ? (
        <div role="status" className="absolute inset-0 z-30 grid place-items-center bg-chrome-black/60">
          <p className="flex items-center gap-2 text-sm text-chrome-white">
            <Loader2 className="h-4 w-4 animate-spin" />
            {getString("titles_player_switching")}
          </p>
        </div>
      ) : null}
      {error && exhausted ? (
        <PlaybackError
          kind={error.kind}
          onRetry={() => {
            setExhausted(false);
            setSwitching(false);
            retry();
          }}
          onClose={close}
        />
      ) : null}
      {mark?.kind === "credits" && scenes ? (
        <div role="status" className="absolute bottom-24 end-6 z-30 flex items-center gap-2 rounded-full border border-chrome-toast-border bg-chrome-toast/95 px-4 py-2 text-sm font-semibold text-chrome-neutral-100 shadow-2xl">
          <Clapperboard size={16} />
          {stayForScenes(scenes)}
        </div>
      ) : mark && !handled.current.has(mark) && !(mark.kind === "credits" && playback.next) ? (
        <SkipButton mark={mark} onSkip={() => skip(mark)} />
      ) : null}
      {skipped ? (
        <div role="status" className="absolute bottom-24 end-6 z-30 flex items-center gap-3 rounded-full border border-chrome-toast-border bg-chrome-toast/95 py-1.5 pe-1.5 ps-4 text-sm text-chrome-neutral-100 shadow-2xl">
          {getString(skipped.mark.kind === "recap" ? "titles_skipped_recap" : "titles_skipped_intro")}
          <button
            type="button"
            onClick={() => {
              seek(skipped.from);
              setSkipped(null);
            }}
            className="rounded-full px-3 py-1 font-semibold text-primary transition-colors duration-200 ease-out hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {getString("titles_skip_undo")}
          </button>
        </div>
      ) : null}
      {ended && playback.next ? (
        <NextEpisodeCard
          detail={playback.next.detail}
          countdown={countdown}
          onPlay={playNext}
          onCancel={() => {
            setCountdown(null);
            setEnded(false);
          }}
        />
      ) : null}
    </div>
  );
}
