import React, { useState, useEffect, useRef } from "react";
import {
  Camera,
  Captions,
  ChevronLeft,
  ChevronRight,
  Expand,
  ListVideo,
  Maximize,
  Maximize2,
  Minimize,
  MessageSquareText,
  MessagesSquare,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  ScrollText,
  Settings as SettingsIcon,
  SkipBack,
  Shrink,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { usePlayerStore, type FullscreenPanel, type PlaybackRate } from "../../store/usePlayerStore";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore, type SponsorBlockCategory } from "../../store/useSettingsStore";
import type {
  AudioTrack,
  CaptionTrack,
  HeatmapMarker,
  StoryboardLevel,
  StreamVariant,
  VideoChapter,
} from "../../types/video";
import { HeatmapStrip } from "./HeatmapStrip";
import { PREVIEW_WIDTH, paintStoryboardTile, pickStoryboardLevel, storyboardTileHeight } from "../../lib/seekPreview";
import { proxiedImage } from "../../lib/imageProxy";
import { useImageProxyStore } from "../../store/useImageProxyStore";
import { AutoplaySwitch } from "./AutoplaySwitch";
import { SpeedButton } from "./SpeedButton";
import { NextButton } from "./NextButton";
import { PlayerSettingsMenu, qualityLabel, type ResizeMenu, type SettingsPane } from "./PlayerSettingsMenu";
import { PlayOnButton } from "../playon/PlayOnButton";
import { PLAYER_MENU_OWNER_ATTR } from "../../lib/playerMenuDismiss";
import { SponsorBlockSubmitDialog } from "./SponsorBlockSubmitDialog";
import {
  PROGRESS_EVENTS,
  cssPercent,
  snapToBarPixel,
  watchBarSteps,
  segmentFillPercent,
  setStyleIfChanged,
  setTextIfChanged,
  shouldAnimateProgress,
} from "../../lib/playerProgress";
import { SponsorBlockIcon } from "../ui/SponsorBlockIcon";
import { sponsorBlockCategoryLabel } from "../../lib/sponsorBlockCategories";
import { isPointSegment, seekBarSegments } from "../../lib/sponsorBlockPolicy";
import { getString } from "../../lib/i18n/index";
import { isAtLiveEdge, liveEdgePosition, liveWindow, readLiveTiming, secondsBehindLive } from "../../lib/liveEdge";
import { Slider } from "../ui/Slider";
import { useWheelVolume } from "../../lib/useWheelVolume";
import { useWheelSeek } from "../../lib/useWheelSeek";
import { useTrackpadGesturesEnabled } from "../../lib/gestures/trackpadGestures";
import { useVolumeLevel } from "../../lib/audio/volumeBoost";
import { usePlayerButton } from "../../lib/playerButtons";
import { SETTINGS } from "../../lib/settings/schema";
import { useNumberPref } from "../../lib/usePreference";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { controlsShade, controlsShadeClasses } from "../../lib/player/controlsShade";
import { watchSeekCollapse } from "../../lib/player/seekCollapse";

export interface FlowPlayerControlsProps {
  title?: string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;

  containerRef: React.RefObject<HTMLDivElement | null>;

  controlsVisible: boolean;
  setControlsVisible: (visible: boolean) => void;
  shouldShowControls: boolean;

  qualities?: StreamVariant[];
  selectedQualityId?: string | null;
  isDashPlayback?: boolean;
  isLive?: boolean;
  onSelectQuality?: (variant: StreamVariant | "auto") => void;

  captions?: CaptionTrack[];
  selectedCaptionId: string;
  setSelectedCaptionId: (id: string) => void;

  audioTracks?: AudioTrack[];
  selectedAudioTrackId?: string | null;
  setSelectedAudioTrackId: (id: string | null) => void;


  muted: boolean;
  setMuted: React.Dispatch<React.SetStateAction<boolean>>;

  isFullscreen: boolean;
  toggleFullscreen: () => void;
  /** The video fills Flow's window rather than the screen; `isFullscreen` is true for both. */
  fillsWindow?: boolean;
  toggleFillWindow?: () => void;

  isPip: boolean;
  togglePictureInPicture: () => void;
  showPipButton?: boolean;
  showFullscreenTitle?: boolean;
  /** The pop-out window has no page under the video, so it keeps the title outside fullscreen. */
  isPopOut?: boolean;

  seekTo: (time: number) => void;
  togglePlay: () => void;
  stepFrame?: (direction: 1 | -1) => void;
  /** Asks where to save the frame on screen, for the optional screenshot button. */
  onSaveFrame: () => void;
  speedOptions?: PlaybackRate[];
  speedSliderEnabled?: boolean;
  onSelectPlaybackRate?: (playbackRate: PlaybackRate) => void;
  /** The 360 view switch in the settings menu; null where it can't show. */
  spherical?: { shown: boolean; onToggle: (shown: boolean) => void } | null;
  /** The player's session loop; null where a video can't loop (live streams). */
  loop?: { on: boolean; onToggle: () => void } | null;
  /** Stable volume for the playing video; not available where YouTube has no second copy of the audio. */
  stableVolume?: { on: boolean; available: boolean; onToggle: (on: boolean) => void } | null;
  /** What the Resize pane needs from the frame; null in the mini player, which always fits. */
  resize?: ResizeMenu | null;

  settingsOpen: boolean;
  setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  /** Told when a quick list on the bar (the speeds) opens or closes, so the bar stays up meanwhile. */
  onQuickMenuChange?: (open: boolean) => void;
  isScrubbing: boolean;
  setIsScrubbing: React.Dispatch<React.SetStateAction<boolean>>;

  chapters?: VideoChapter[];
  /** The most-replayed graph drawn above the seek bar. */
  heatmap?: HeatmapMarker[];
  /** Preview frames shown while hovering the seek bar. */
  storyboard?: StoryboardLevel[];
  activeQualityLabel?: string;
}

const defaultSpeedOptions: PlaybackRate[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/** The time pill's first number: where playback is, or with a minus how much is left. */
export function elapsedOrRemaining(current: number, duration: number, remaining: boolean): string {
  return remaining && duration > 0 ? `-${formatTime(Math.max(0, duration - current))}` : formatTime(current);
}

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
      .toString()
      .padStart(2, "0")}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export const FlowPlayerControls: React.FC<FlowPlayerControlsProps> = ({
  title,
  containerRef,
  shouldShowControls,
  qualities = [],
  selectedQualityId,
  isDashPlayback = false,
  isLive = false,
  onSelectQuality,
  captions = [],
  selectedCaptionId,
  setSelectedCaptionId,
  audioTracks = [],
  selectedAudioTrackId,
  setSelectedAudioTrackId,
  muted,
  setMuted,
  isFullscreen,
  toggleFullscreen,
  fillsWindow = false,
  toggleFillWindow,
  isPip,
  togglePictureInPicture,
  showPipButton = true,
  showFullscreenTitle = false,
  isPopOut = false,
  seekTo,
  togglePlay,
  stepFrame,
  onSaveFrame,
  speedOptions = defaultSpeedOptions,
  speedSliderEnabled = false,
  onSelectPlaybackRate,
  spherical = null,
  resize = null,
  loop = null,
  stableVolume = null,
  settingsOpen,
  setSettingsOpen,
  onQuickMenuChange,
  isScrubbing,
  setIsScrubbing,
  chapters = [],
  heatmap,
  storyboard,
  activeQualityLabel,
}) => {
  // Field by field: a bare `usePlayerStore()` re-rendered the controls on every time tick.
  const {
    isPlaying,
    currentVideo,
    volume,
    playbackRate,
    setPlaybackRate,
    duration,
    playPrevious,
    isTheaterMode,
    setIsTheaterMode,
    sponsorBlockSegments,
    isChaptersPanelOpen,
    setIsChaptersPanelOpen,
    isQueuePanelOpen,
    setIsQueuePanelOpen,
    fullscreenPanel,
    setFullscreenPanel,
    isLiveChatAvailable,
    isCommentsAvailable,
    queue,
    playlistContext,
    isLiveChatOpen,
    setIsLiveChatOpen,
  } = usePlayerStore(
    useShallow((state) => ({
      isPlaying: state.isPlaying,
      currentVideo: state.currentVideo,
      volume: state.volume,
      playbackRate: state.playbackRate,
      setPlaybackRate: state.setPlaybackRate,
      duration: state.duration,
      playPrevious: state.playPrevious,
      isTheaterMode: state.isTheaterMode,
      setIsTheaterMode: state.setIsTheaterMode,
      sponsorBlockSegments: state.sponsorBlockSegments,
      isChaptersPanelOpen: state.isChaptersPanelOpen,
      setIsChaptersPanelOpen: state.setIsChaptersPanelOpen,
      isQueuePanelOpen: state.isQueuePanelOpen,
      setIsQueuePanelOpen: state.setIsQueuePanelOpen,
      fullscreenPanel: state.fullscreenPanel,
      setFullscreenPanel: state.setFullscreenPanel,
      isLiveChatAvailable: state.isLiveChatAvailable,
      isCommentsAvailable: state.isCommentsAvailable,
      queue: state.queue,
      playlistContext: state.playlistContext,
      isLiveChatOpen: state.isLiveChatOpen,
      setIsLiveChatOpen: state.setIsLiveChatOpen,
    })),
  );

  const showNextPrevious = usePlayerButton("nextPrevious");
  const showVolume = usePlayerButton("volume");
  const showChapters = usePlayerButton("chapters");
  const showQueue = usePlayerButton("queue") && (queue.length > 1 || playlistContext !== null);
  const showAutoplay = usePlayerButton("autoplay");
  const showLiveChat = usePlayerButton("liveChat");
  const showComments = usePlayerButton("comments");
  const showSponsorBlock = usePlayerButton("sponsorBlock");
  const showQuality = usePlayerButton("quality");
  const showSpeed = usePlayerButton("speed");
  const showCaptions = usePlayerButton("captions");
  const showScreenshot = usePlayerButton("screenshot");
  const showPlayOn = usePlayerButton("playOn");
  const showTheater = usePlayerButton("theater");
  const showFillWindow = usePlayerButton("fillWindow") && !isPopOut && (!isFullscreen || fillsWindow);
  const showFullscreen = usePlayerButton("fullscreen");
  const frameStepEnabled = useAppSettingsStore((s) => s.values[SETTINGS.FRAME_STEP_BUTTONS_ENABLED] === "true");
  const idleStripEnabled = useAppSettingsStore((s) => s.values[SETTINGS.IDLE_PROGRESS_STRIP_ENABLED] !== "false");
  const shade = controlsShadeClasses(controlsShade(useAppSettingsStore((s) => s.values[SETTINGS.PLAYER_CONTROLS_SHADE])));
  // Everything but the seek bar fades with the controls; the bar slides into the bottom strip instead.
  const fade = cx("transition-opacity duration-200", shouldShowControls ? "opacity-100" : "opacity-0");
  const collapsed = idleStripEnabled && !isLive && !shouldShowControls && !isScrubbing;
  const [showRemaining, setShowRemaining] = useState(false);
  const showRemainingRef = useRef(showRemaining);
  showRemainingRef.current = showRemaining;

  const { level: volumeLevel, maxLevel, setLevel: setVolumeLevel } = useVolumeLevel();
  const changeVolume = (value: number) => {
    setVolumeLevel(value);
    setMuted(value === 0);
  };
  const volumeWheelRef = useWheelVolume({
    volume: volumeLevel,
    max: maxLevel,
    muted,
    onVolumeChange: changeVolume,
    onUnmute: () => setMuted(false),
  });

  // In fullscreen the panel buttons drive the side panel beside the video instead of the sidebar.
  const sidebarPanelOpen: Partial<Record<FullscreenPanel, boolean>> = {
    queue: isQueuePanelOpen,
    chapters: isChaptersPanelOpen,
    chat: isLiveChatOpen,
  };
  const panelOpen = (panel: FullscreenPanel) =>
    isFullscreen ? fullscreenPanel === panel : Boolean(sidebarPanelOpen[panel]);
  const togglePanel = (panel: FullscreenPanel) => {
    if (isFullscreen) setFullscreenPanel(fullscreenPanel === panel ? null : panel);
    else if (panel === "queue") setIsQueuePanelOpen(!isQueuePanelOpen);
    else if (panel === "chapters") setIsChaptersPanelOpen(!isChaptersPanelOpen);
    else if (panel === "chat") setIsLiveChatOpen(!isLiveChatOpen);
  };
  const panelButtonClass = (panel: FullscreenPanel) =>
    cx("grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10", panelOpen(panel) && "bg-chrome-white/15 text-primary/90");

  const { sponsorBlockColors, sponsorBlockActions, sponsorBlockEnabled, sbSubmitEnabled } = useSettingsStore(
    useShallow((state) => ({
      sponsorBlockColors: state.sponsorBlockColors,
      sponsorBlockActions: state.sponsorBlockActions,
      sponsorBlockEnabled: state.sponsorBlockEnabled,
      sbSubmitEnabled: state.sbSubmitEnabled,
    })),
  );
  const barSegments = React.useMemo(
    () => (sponsorBlockEnabled ? seekBarSegments(sponsorBlockSegments, sponsorBlockActions) : []),
    [sponsorBlockActions, sponsorBlockEnabled, sponsorBlockSegments],
  );
  const selectPlaybackRate = onSelectPlaybackRate ?? setPlaybackRate;

  const [settingsPane, setSettingsPane] = useState<SettingsPane>("root");
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [submitAtSeconds, setSubmitAtSeconds] = useState(0);
  const chapterPillRef = useRef<HTMLButtonElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  // Hovered or being dragged: the only time the thumb shows, so the only time it is moved.
  const seekBarActiveRef = useRef(false);
  const drawSeekBarRef = useRef<() => void>(() => {});
  const currentTimeRef = useRef<HTMLSpanElement>(null);
  const [seekStep] = useNumberPref(SETTINGS.DOUBLE_TAP_SEEK_SECONDS, 10);
  const trackpadGestures = useTrackpadGesturesEnabled();
  // In windowed playback, the wheel over the timeline scrolls the Watch page. Full screen and the pop-out have no page.
  const seekWheelRef = useWheelSeek({ enabled: (isFullscreen || isPopOut) && trackpadGestures && !isLive, step: seekStep, duration, seekTo });
  // One menu at a time: the speed list closes the settings menu as it opens.
  const handleSpeedListChange = React.useCallback((open: boolean) => {
    if (open) setSettingsOpen(false);
    onQuickMenuChange?.(open);
  }, [onQuickMenuChange, setSettingsOpen]);

  const setSeekTrack = React.useCallback(
    (node: HTMLDivElement | null) => {
      const stopWheel = seekWheelRef(node);
      const stopCollapse = node ? watchSeekCollapse(node) : undefined;
      return () => {
        stopWheel?.();
        stopCollapse?.();
      };
    },
    [seekWheelRef],
  );
  const durationTimeRef = useRef<HTMLSpanElement>(null);
  const hoverPillRef = useRef<HTMLDivElement>(null);
  const hoverTextRef = useRef<HTMLSpanElement>(null);
  const hoverSegmentRef = useRef<HTMLSpanElement>(null);
  const hoverSegmentDotRef = useRef<HTMLSpanElement>(null);
  const hoverSegmentLabelRef = useRef<HTMLSpanElement>(null);
  const hoverPreviewRef = useRef<HTMLDivElement>(null);
  const liveDotRef = useRef<HTMLSpanElement>(null);
  const timePillRef = useRef<HTMLDivElement>(null);
  const proxyBase = useImageProxyStore((state) => state.base);
  const previewLevel = pickStoryboardLevel(storyboard);
  const previewHeight = previewLevel ? storyboardTileHeight(previewLevel) : 0;

  const segments = React.useMemo(() => {
    if (isLive || !chapters || chapters.length === 0) {
      return [{ title: "", startSeconds: 0, endSeconds: duration || 1 }];
    }
    const sorted = [...chapters].sort((a, b) => a.startSeconds - b.startSeconds);
    const firstChapter = sorted[0];
    if (firstChapter && firstChapter.startSeconds > 0) {
      sorted.unshift({
        title: getString('player_intro'),
        startSeconds: 0,
        endSeconds: firstChapter.startSeconds,
      });
    }
    const capped = sorted.map((chapter, idx) => {
      const nextStart = sorted[idx + 1]?.startSeconds ?? duration;
      return {
        ...chapter,
        endSeconds: Math.max(chapter.endSeconds || nextStart, nextStart),
      };
    });
    return capped;
  }, [chapters, duration, isLive]);

  const animateProgress = shouldAnimateProgress(isPlaying, shouldShowControls, isScrubbing);

  // A drag can end away from the bar, where no mouseleave follows it.
  useEffect(() => {
    const track = containerRef.current?.querySelector("[data-progress-track]");
    seekBarActiveRef.current = isScrubbing || Boolean(track?.matches(":hover"));
  }, [isScrubbing, containerRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // `segments` is a dependency, so these fills are current for this run.
    const progressFills = [...container.querySelectorAll<HTMLElement>(".chapter-progress-fill")];
    const bufferedFills = [...container.querySelectorAll<HTMLElement>(".chapter-buffered-fill")];
    const chapterTitle = chapterPillRef.current?.querySelector<HTMLElement>(".chapter-title");
    let video = container.querySelector("video");
    let steps = 0;
    const stopWatchingWidth = watchBarSteps(container.querySelector("[data-progress-track]"), (next) => (steps = next));

    const updateProgress = () => {
      if (!video?.isConnected) video = container.querySelector("video");
      if (!video) return;
      const cur = video.currentTime;
      // The thumb is scaled to nothing unless the bar is hovered or dragged.
      const playhead = seekBarActiveRef.current ? playheadRef.current : null;

      // Live: the seekbar tracks the DVR window without jittering at the live edge.
      if (isLive) {
        const { start, end } = liveWindow(video);
        const win = Math.max(1, end - start);
        const timing = readLiveTiming(video);
        const atEdge = isAtLiveEdge(cur, end, timing);
        const livePct = atEdge
          ? "100%"
          : cssPercent(Math.min(100, Math.max(0, (snapToBarPixel(cur - start, win, steps) / win) * 100)));
        for (const fill of [...progressFills, ...bufferedFills]) setStyleIfChanged(fill, "width", livePct);
        setStyleIfChanged(playhead, "left", livePct);
        setStyleIfChanged(chapterPillRef.current, "display", "none");
        // The Live button beside it already says so at the edge.
        setStyleIfChanged(timePillRef.current, "display", atEdge ? "none" : "");
        if (!atEdge) setTextIfChanged(currentTimeRef.current, `-${formatTime(secondsBehindLive(cur, end, timing))}`);
        const dotClass = atEdge
          ? "live-dot h-1.5 w-1.5 rounded-full bg-chrome-red-500 animate-pulse"
          : "h-1.5 w-1.5 rounded-full bg-chrome-zinc-500";
        if (liveDotRef.current && liveDotRef.current.className !== dotClass) liveDotRef.current.className = dotClass;
        return;
      }
      setStyleIfChanged(timePillRef.current, "display", "");

      const dur = video.duration || duration || 0;
      // Every bar below is drawn from the same snapped position, so none of them is rewritten
      // until the playhead has moved a whole device pixel.
      const shown = snapToBarPixel(cur, dur, steps);
      const pct = cssPercent(dur > 0 ? Math.min(100, Math.max(0, (shown / dur) * 100)) : 0);
      setStyleIfChanged(playhead, "left", pct);

      for (const fill of progressFills) {
        const start = parseFloat(fill.dataset.start || "0");
        const end = parseFloat(fill.dataset.end || "0");
        setStyleIfChanged(fill, "width", cssPercent(segmentFillPercent(shown, start, end)));
      }
      const bufferedEnd = video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) : 0;
      const bufferedTime = snapToBarPixel(bufferedEnd, dur, steps);
      for (const fill of bufferedFills) {
        const start = parseFloat(fill.dataset.start || "0");
        const end = parseFloat(fill.dataset.end || "0");
        setStyleIfChanged(fill, "width", cssPercent(segmentFillPercent(bufferedTime, start, end)));
      }

      setTextIfChanged(currentTimeRef.current, elapsedOrRemaining(cur, dur, showRemainingRef.current));
      setTextIfChanged(durationTimeRef.current, formatTime(dur));

      const activeChapter = segments?.find((c) => cur >= c.startSeconds && cur <= c.endSeconds);
      if (activeChapter?.title) {
        setStyleIfChanged(chapterPillRef.current, "display", "flex");
        setTextIfChanged(chapterTitle, activeChapter.title);
      } else {
        setStyleIfChanged(chapterPillRef.current, "display", "none");
      }
    };

    updateProgress();
    drawSeekBarRef.current = updateProgress;
    const source = video;
    // "progress" too, so the buffered part of the bar grows while paused.
    const events = [...PROGRESS_EVENTS, "progress"] as const;
    for (const event of events) source?.addEventListener(event, updateProgress);

    let frame: number | null = null;
    if (animateProgress) {
      const tick = () => {
        updateProgress();
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      stopWatchingWidth();
      for (const event of events) source?.removeEventListener(event, updateProgress);
    };
  }, [animateProgress, containerRef, duration, segments, isLive, showRemaining]);

  const progressPct =
    duration > 0
      ? Math.min(100, Math.max(0, (usePlayerStore.getState().currentTime / duration) * 100))
      : 0;

  const supportedQualities = qualities;

  const updateHoverPreview = (clientX: number, trackEl?: HTMLElement) => {
    const pill = hoverPillRef.current;
    if (!pill) return;
    const track =
      trackEl ?? containerRef.current?.querySelector<HTMLElement>("[data-progress-track]");
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = Math.min(rect.width, Math.max(0, clientX - rect.left));

    if (isLive) {
      const video = containerRef.current?.querySelector("video");
      if (video && video.seekable.length) {
        const { start, end } = liveWindow(video);
        const win = Math.max(1, end - start);
        const targetTime = start + (x / rect.width) * win;
        const timing = readLiveTiming(video);
        pill.style.left = `${Math.min(rect.width - 24, Math.max(24, x))}px`;
        pill.style.opacity = "1";
        if (hoverTextRef.current) {
          hoverTextRef.current.textContent = isAtLiveEdge(targetTime, end, timing)
            ? getString("live_badge")
            : `-${formatTime(secondsBehindLive(targetTime, end, timing))}`;
        }
        if (hoverSegmentRef.current) {
          hoverSegmentRef.current.style.display = "none";
        }
      }
      return;
    }
    if (!(duration > 0)) return;
    // A preview frame is wider than the pill's text; keep it inside the player.
    const half = previewLevel ? PREVIEW_WIDTH / 2 : 0;
    pill.style.left = `${Math.min(rect.width - half, Math.max(half, x))}px`;
    pill.style.opacity = "1";
    const time = (x / rect.width) * duration;
    const preview = hoverPreviewRef.current;
    if (preview && previewLevel) {
      paintStoryboardTile(preview, previewLevel, time, (url) => proxiedImage(url, proxyBase));
    }
    if (hoverTextRef.current) {
      const chapter = segments?.find((c) => time >= c.startSeconds && time <= c.endSeconds);
      hoverTextRef.current.textContent = chapter?.title
        ? `${formatTime(time)} • ${chapter.title}`
        : formatTime(time);
    }
    if (hoverSegmentRef.current && hoverSegmentDotRef.current && hoverSegmentLabelRef.current) {
      const sbSegment = barSegments.find(
        (candidate) => time >= candidate.segment[0] && time <= candidate.segment[1],
      );
      hoverSegmentRef.current.style.display = sbSegment ? "flex" : "none";
      if (sbSegment) {
        hoverSegmentDotRef.current.style.backgroundColor =
          sponsorBlockColors[sbSegment.category as SponsorBlockCategory] ||
          "var(--color-chrome-red-500)";
        hoverSegmentLabelRef.current.textContent = sponsorBlockCategoryLabel(sbSegment.category);
      }
    }
  };

  const hideHoverPreview = () => {
    if (hoverPillRef.current) hoverPillRef.current.style.opacity = "0";
  };

  useEffect(() => {
    if (!isScrubbing) return;

    const handlePointerMove = (e: PointerEvent) => {
      const track = containerRef.current?.querySelector(
        "[data-progress-track]"
      );
      if (!(track instanceof HTMLElement)) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.min(
        1,
        Math.max(0, (e.clientX - rect.left) / rect.width)
      );
      updateHoverPreview(e.clientX, track);
      if (isLive) {
        const video = containerRef.current?.querySelector("video");
        if (!video || !video.seekable.length) return;
        const { start, end } = liveWindow(video);
        seekTo(start + ratio * Math.max(0, end - start));
        return;
      }
      if (duration <= 0) return;
      seekTo(ratio * duration);
    };

    const handlePointerUp = () => {
      hideHoverPreview();
      setIsScrubbing(false);
    };

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);

    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isScrubbing, duration, seekTo, setIsScrubbing, containerRef, isLive]);

  const handlePointerSeek = (clientX: number) => {
    const track = containerRef.current?.querySelector("[data-progress-track]");
    if (!(track instanceof HTMLElement)) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    if (isLive) {
      const video = containerRef.current?.querySelector("video");
      if (!video || !video.seekable.length) return;
      const { start, end } = liveWindow(video);
      seekTo(start + ratio * Math.max(0, end - start));
      return;
    }
    if (duration <= 0) return;
    seekTo(ratio * duration);
  };

  const seekToLiveEdge = () => {
    const video = containerRef.current?.querySelector("video");
    if (video && video.seekable.length) {
      seekTo(liveEdgePosition(liveWindow(video), readLiveTiming(video)));
    }
  };

  const handleProgressMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!seekBarActiveRef.current) {
      seekBarActiveRef.current = true;
      // Put the thumb where the video is before it springs into view.
      drawSeekBarRef.current();
    }
    updateHoverPreview(event.clientX, event.currentTarget);
  };

  return (
    <>
      <div
        className={cx(
          "pointer-events-none absolute inset-0 z-20 flex h-full w-full flex-col justify-end pt-24",
          isTheaterMode ? "px-4 pb-3 sm:px-6 sm:pb-4 lg:px-8" : "px-3 pb-3 sm:px-5 sm:pb-4",
        )}
      >
        {/* The scrim only covers the band the controls sit in, and that band shrinks with the player, so a
            small player is not mostly shade (#719). Spread over the whole player it was also blended into
            every video frame, across every pixel of the picture. */}
        {shade.scrim && (
          <div className={cx("absolute inset-x-0 bottom-0 -z-10 h-[clamp(7rem,38%,12rem)] max-h-full bg-gradient-to-t to-transparent", shade.scrim, fade)} />
        )}
        <div
          className="pointer-events-auto"
          onClick={(event) => event.stopPropagation()}
        >
          {title && (isFullscreen ? showFullscreenTitle : isPopOut) && (
            <div dir="auto" className={cx("mb-2 hidden max-w-[70%] truncate text-sm font-bold text-chrome-white/95 sm:block", shade.title && cx("w-fit rounded-full px-3 py-1", shade.title), fade)}>
              {title}
            </div>
          )}

          <div
            ref={setSeekTrack}
            data-progress-track
            data-collapsed={collapsed ? "true" : undefined}
            className={cx(
              "seek-track-collapsible group/seekbar relative flex h-6 cursor-pointer items-center",
              !shouldShowControls && !collapsed && "opacity-0",
            )}
            onMouseMove={handleProgressMove}
            onMouseLeave={() => {
              seekBarActiveRef.current = isScrubbing;
              // During a drag the document-level pointermove owns the pill.
              if (!isScrubbing) hideHoverPreview();
            }}
            onMouseDown={(event) => {
              setIsScrubbing(true);
              handlePointerSeek(event.clientX);
            }}
            onMouseUp={() => setIsScrubbing(false)}
            onClick={(event) => handlePointerSeek(event.clientX)}
          >
            {!isLive && (
              <div className={fade}>
                <HeatmapStrip markers={heatmap} duration={duration} />
              </div>
            )}

            {/* Split Chapter Seekbar Track — the whole track springs taller on hover/scrub, mirroring the mobile seekbar. */}
            <div className="relative flex h-full w-full select-none items-center gap-[3px] pointer-events-none">
              {segments.map((segment, idx) => {
                const segmentDuration = segment.endSeconds - segment.startSeconds;
                return (
                  <div
                    key={`seekbar-segment-${idx}`}
                    className="group/seg pointer-events-auto relative flex h-full flex-1 items-center"
                    style={{
                      flexGrow: Math.max(0.1, segmentDuration),
                    }}
                  >
                    <div className={cx("relative h-[5px] w-full overflow-hidden rounded-full transition-[height] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/seg:h-[10px]", shade.track)}>
                      {/* Buffered Fill for this Segment */}
                      <div
                        className="chapter-buffered-fill absolute inset-y-0 left-0 rounded-full bg-chrome-white/40 pointer-events-none transition-[width] duration-150"
                        data-start={segment.startSeconds}
                        data-end={segment.endSeconds}
                        style={{ width: "0%" }}
                      />

                      {/* Playback Progress Fill for this Segment */}
                      <div
                        className="chapter-progress-fill absolute inset-y-0 left-0 rounded-full bg-primary pointer-events-none"
                        data-start={segment.startSeconds}
                        data-end={segment.endSeconds}
                        style={{ width: "0%" }}
                      />

                      {/* SponsorBlock segments drawn above the progress fill so they stay visible after playback passes them. */}
                      {barSegments.map((sbSeg) => {
                        const sStart = sbSeg.segment[0];
                        // A highlight is a single moment: a short mark, or it wouldn't be drawn.
                        const sEnd = isPointSegment(sbSeg) ? sStart + Math.max(1, duration * 0.004) : sbSeg.segment[1];
                        const overlapStart = Math.max(segment.startSeconds, sStart);
                        const overlapEnd = Math.min(segment.endSeconds, sEnd);
                        if (overlapStart < overlapEnd) {
                          const leftPct = ((overlapStart - segment.startSeconds) / (segment.endSeconds - segment.startSeconds)) * 100;
                          const widthPct = ((overlapEnd - overlapStart) / (segment.endSeconds - segment.startSeconds)) * 100;
                          const segmentColor = sponsorBlockColors[sbSeg.category as SponsorBlockCategory] || "var(--color-chrome-red-500)";
                          return (
                            <div
                              key={sbSeg.UUID}
                              className="absolute inset-y-0 pointer-events-none opacity-80"
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                backgroundColor: segmentColor
                              }}
                            />
                          );
                        }
                        return null;
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Playhead thumb — hidden until hover/scrub, then springs in: white knob + primary ring + soft state layer, like the mobile thumb. */}
            <div
              ref={playheadRef}
              className={cx(
                "absolute top-1/2 z-40 -translate-x-1/2 -translate-y-1/2 pointer-events-none",
                "transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
                isScrubbing ? "scale-100" : "scale-0 group-hover/seekbar:scale-100"
              )}
              style={{ left: `${progressPct}%` }}
            >
              <div className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/20" />
              <div className="relative h-3.5 w-3.5 rounded-full border-[3px] border-primary bg-chrome-white shadow-md shadow-chrome-black/40" />
            </div>

            {/* Hover preview pill — always mounted so the imperative position
                writes land before it fades in; only opacity animates. */}
            {!isLive && (
              <div
                ref={hoverPillRef}
                className="absolute bottom-8 -translate-x-1/2 flex flex-col items-center pointer-events-none z-50 opacity-0 transition-opacity duration-75"
                style={{ left: 0 }}
              >
                {previewLevel && (
                  <div
                    ref={hoverPreviewRef}
                    className="mb-1.5 overflow-hidden rounded-lg border border-chrome-white/10 bg-chrome-black bg-no-repeat"
                    style={{ width: PREVIEW_WIDTH, height: previewHeight }}
                  />
                )}
                <div className="bg-chrome-black/80 border border-chrome-white/10 px-2 py-1 rounded-2xl text-chrome-white min-w-max text-center flex flex-col items-center gap-0.5 leading-tight">
                  <span ref={hoverTextRef} className="text-[12px] font-medium font-sans" />
                  <span
                    ref={hoverSegmentRef}
                    className="hidden items-center gap-1.5 text-[11px] font-semibold font-sans text-chrome-white/85"
                  >
                    <span ref={hoverSegmentDotRef} className="h-2 w-2 shrink-0 rounded-full" />
                    <span ref={hoverSegmentLabelRef} />
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className={cx("flex items-center justify-between gap-3", fade)}>
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              {showNextPrevious && (
                <button
                  type="button"
                  title={getString('previous')}
                  onClick={playPrevious}
                  className={cx("grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10", shade.bare)}
                >
                  <SkipBack size={19} fill="currentColor" />
                </button>
              )}
              <button
                type="button"
                title={isPlaying ? "Pause" : "Play"}
                onClick={togglePlay}
                className={cx("grid h-10 w-10 place-items-center rounded-full text-chrome-white hover:bg-chrome-white/10 transition-transform active:scale-95", shade.pill)}
              >
                {isPlaying ? (
                  <Pause size={24} fill="currentColor" />
                ) : (
                  <Play size={24} fill="currentColor" className="ml-0.5" />
                )}
              </button>
              {frameStepEnabled && !isPlaying && stepFrame && (
                <>
                  <button
                    type="button"
                    title={getString("player_previous_frame")}
                    aria-label={getString("player_previous_frame")}
                    onClick={() => stepFrame(-1)}
                    className={cx("grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10", shade.bare)}
                  >
                    <ChevronLeft size={19} />
                  </button>
                  <button
                    type="button"
                    title={getString("player_next_frame")}
                    aria-label={getString("player_next_frame")}
                    onClick={() => stepFrame(1)}
                    className={cx("grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10", shade.bare)}
                  >
                    <ChevronRight size={19} />
                  </button>
                </>
              )}
              {showNextPrevious && (
                <NextButton className={cx("grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10", shade.bare)} />
              )}

              {showVolume && (
              <div ref={volumeWheelRef} className={cx("group/volume hidden items-center sm:flex rounded-full hover:pr-2", shade.pill)}>
                <button
                  type="button"
                  title={getString('music_mute')}
                  onClick={() => setMuted((value) => !value)}
                  className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10"
                >
                  {muted || volume === 0 ? (
                    <VolumeX size={19} />
                  ) : volume < 0.55 ? (
                    <Volume1 size={19} />
                  ) : (
                    <Volume2 size={19} />
                  )}
                </button>
                <div className="w-0 overflow-hidden opacity-0 transition-all group-hover/volume:w-20 group-hover/volume:opacity-100">
                  <Slider
                    aria-label={getString('music_volume')}
                    min={0}
                    max={maxLevel}
                    step={0.01}
                    value={muted ? 0 : volumeLevel}
                    onChange={changeVolume}
                  />
                </div>

              </div>
              )}

              <div className="ml-1 flex items-center gap-1.5">
                <div
                  ref={timePillRef}
                  role={isLive ? undefined : "button"}
                  title={isLive ? undefined : getString("player_time_toggle")}
                  onClick={isLive ? undefined : () => setShowRemaining((value) => !value)}
                  className={cx("whitespace-nowrap text-xs font-semibold text-chrome-white sm:text-sm rounded-full px-2 py-1 tabular-nums", shade.pill, !isLive && "cursor-pointer")}
                >
                  <span ref={currentTimeRef} />
                  {!isLive && (
                    <>
                      {" "}
                      <span className="text-chrome-zinc-400">/</span>{" "}
                      <span ref={durationTimeRef} />
                    </>
                  )}
                </div>
                {isLive && (
                  <button
                    type="button"
                    title={getString('player_go_to_live')}
                    onClick={seekToLiveEdge}
                    className={cx("flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-xs font-bold uppercase tracking-wide text-chrome-white hover:bg-chrome-white/10", shade.pill)}
                  >
                    <span ref={liveDotRef} className="live-dot h-1.5 w-1.5 rounded-full bg-chrome-red-500 animate-pulse" />
                    {getString("live_badge")}
                  </button>
                )}
              </div>

              <button
                ref={showChapters ? chapterPillRef : undefined}
                type="button"
                onClick={() => togglePanel("chapters")}
                className={cx("hidden items-center gap-1.5 text-xs font-medium text-chrome-white sm:text-sm hover:bg-chrome-white/10 rounded-full px-2 py-1 transition-all select-none cursor-pointer active:scale-95 group/pill max-w-[150px] sm:max-w-[260px] truncate", shade.pill)}
              >
                <span className="chapter-title truncate"></span>
                <ChevronRight size={14} className="text-chrome-zinc-400 group-hover/pill:text-chrome-white transition-colors shrink-0" />
              </button>
            </div>

            <div className={cx("flex items-center gap-1 sm:gap-2 rounded-full px-1 py-1", shade.pill)}>
              {isFullscreen && showChapters && (
                <button
                  type="button"
                  title={getString("player_panel_chapters")}
                  aria-label={getString("player_panel_chapters")}
                  aria-pressed={panelOpen("chapters")}
                  onClick={() => togglePanel("chapters")}
                  className={panelButtonClass("chapters")}
                >
                  <ScrollText size={19} />
                </button>
              )}
              {showQueue && (
                <button
                  type="button"
                  title={getString("queue_title")}
                  aria-label={getString("queue_title")}
                  aria-pressed={panelOpen("queue")}
                  onClick={() => togglePanel("queue")}
                  className={panelButtonClass("queue")}
                >
                  <ListVideo size={19} />
                </button>
              )}
              {isLiveChatAvailable && showLiveChat && (
                <button
                  type="button"
                  title={getString("live_chat_title")}
                  aria-label={getString("live_chat_title")}
                  aria-pressed={panelOpen("chat")}
                  onClick={() => togglePanel("chat")}
                  className={panelButtonClass("chat")}
                >
                  <MessageSquareText size={19} />
                </button>
              )}
              {isFullscreen && isCommentsAvailable && showComments && (
                <button
                  type="button"
                  title={getString("watch_comments")}
                  aria-label={getString("watch_comments")}
                  aria-pressed={panelOpen("comments")}
                  onClick={() => togglePanel("comments")}
                  className={panelButtonClass("comments")}
                >
                  <MessagesSquare size={19} />
                </button>
              )}
              {sbSubmitEnabled && currentVideo && showSponsorBlock && (
                <button
                  type="button"
                  title={getString('player_submit_sponsorblock_segment')}
                  aria-label={getString('player_submit_sponsorblock_segment')}
                  onClick={() => {
                    setSubmitAtSeconds(usePlayerStore.getState().currentTime);
                    setSubmitDialogOpen(true);
                  }}
                  className="hidden h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 sm:grid"
                >
                  <SponsorBlockIcon className="h-[18px] w-[18px]" />
                </button>
              )}
              {showAutoplay && <AutoplaySwitch />}
              {showQuality && (
              <button
                type="button"
                {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
                title={getString("player_menu_quality")}
                onClick={() => {
                  if (settingsOpen && settingsPane === "quality") {
                    setSettingsOpen(false);
                    setSettingsPane("root");
                  } else {
                    setSettingsOpen(true);
                    setSettingsPane("quality");
                  }
                }}
                className="hidden h-7 items-center rounded-full px-2 text-xs font-bold text-chrome-white hover:bg-chrome-white/10 sm:flex"
              >
                {qualityLabel(selectedQualityId || "auto", supportedQualities, activeQualityLabel)}
              </button>
              )}
              {showSpeed && (
                <SpeedButton
                  rate={playbackRate}
                  options={speedOptions}
                  onSelect={selectPlaybackRate}
                  onOpenChange={handleSpeedListChange}
                />
              )}
              {showScreenshot && (
                <button
                  type="button"
                  title={getString("settings_button_screenshot")}
                  aria-label={getString("settings_button_screenshot")}
                  onClick={onSaveFrame}
                  className="hidden h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 sm:grid"
                >
                  <Camera size={19} />
                </button>
              )}
              {showCaptions && (
              <button
                type="button"
                {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
                title={getString("player_menu_captions")}
                aria-label={getString("player_menu_captions")}
                onClick={() => {
                  if (settingsOpen && settingsPane === "captions") {
                    setSettingsOpen(false);
                    setSettingsPane("root");
                  } else {
                    setSettingsOpen(true);
                    setSettingsPane("captions");
                  }
                }}
                className={cx(
                  "grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10",
                  selectedCaptionId !== "off" && "text-primary/90"
                )}
              >
                <Captions size={19} />
              </button>
              )}
              <button
                type="button"
                {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
                title={getString("player_menu_settings")}
                aria-label={getString("player_menu_settings")}
                aria-expanded={settingsOpen}
                onClick={() => {
                  setSettingsOpen((value) => !value);
                  setSettingsPane("root");
                }}
                className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10"
              >
                <SettingsIcon
                  size={19}
                  className={
                    settingsOpen
                      ? "rotate-90 transition-transform text-primary/90"
                      : "transition-transform"
                  }
                />
              </button>
              {showPlayOn && (
                <PlayOnButton className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10" iconSize={19} />
              )}
              {showPipButton && (
                <button
                  type="button"
                  title={getString('player_picture_in_picture')}
                  onClick={togglePictureInPicture}
                  className={cx(
                    "hidden h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 sm:grid",
                    isPip && "bg-chrome-white/15"
                  )}
                >
                  <PictureInPicture2 size={19} />
                </button>
              )}
              {!isFullscreen && showTheater && (
                <button
                  type="button"
                  title={getString('player_theater_mode')}
                  onClick={() => setIsTheaterMode(!isTheaterMode)}
                  className={cx(
                    "grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10",
                    isTheaterMode && "bg-chrome-white/15"
                  )}
                >
                  {isTheaterMode ? <Shrink size={19} /> : <Expand size={19} />}
                </button>
              )}
              {showFillWindow && (
                <button
                  type="button"
                  title={getString("settings_button_fill_window")}
                  aria-label={getString("settings_button_fill_window")}
                  aria-pressed={fillsWindow}
                  onClick={toggleFillWindow}
                  className={cx(
                    "grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10",
                    fillsWindow && "bg-chrome-white/15"
                  )}
                >
                  {fillsWindow ? <Minimize size={19} /> : <Maximize size={19} />}
                </button>
              )}
              {showFullscreen && (
                <button
                  type="button"
                  title={getString('player_fullscreen')}
                  onClick={toggleFullscreen}
                  className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10"
                >
                  {isFullscreen && !fillsWindow ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <PlayerSettingsMenu
        open={settingsOpen}
        pane={settingsPane}
        onPaneChange={setSettingsPane}
        onClose={() => setSettingsOpen(false)}
        qualities={supportedQualities}
        selectedQualityId={selectedQualityId || "auto"}
        activeQualityLabel={activeQualityLabel}
        isDashPlayback={isDashPlayback}
        onSelectQuality={onSelectQuality}
        captions={captions}
        selectedCaptionId={selectedCaptionId}
        setSelectedCaptionId={setSelectedCaptionId}
        audioTracks={audioTracks}
        selectedAudioTrackId={selectedAudioTrackId}
        setSelectedAudioTrackId={setSelectedAudioTrackId}
        speedOptions={speedOptions}
        speedSliderEnabled={speedSliderEnabled}
        playbackRate={playbackRate}
        onSelectPlaybackRate={selectPlaybackRate}
        spherical={spherical}
        loop={loop}
        stableVolume={stableVolume}
        resize={resize}
      />

      {submitDialogOpen && currentVideo && (
        <SponsorBlockSubmitDialog
          videoId={currentVideo.id}
          currentSeconds={submitAtSeconds}
          onClose={() => setSubmitDialogOpen(false)}
        />
      )}
    </>
  );
};

export default FlowPlayerControls;
