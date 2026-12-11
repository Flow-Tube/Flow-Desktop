import React, { useEffect, useRef, useState } from "react";
import {
  AppWindow,
  Bug,
  Camera,
  ImageDown,
  Info,
  Link,
  Pause,
  PictureInPicture2,
  Play,
  Repeat1,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { usePlayerStore, type PlaybackRate } from "../../../store/usePlayerStore";
import { useAppSettingsStore } from "../../../store/useAppSettingsStore";
import { SETTINGS } from "../../../lib/settings/schema";
import { copyText } from "../../../lib/clipboard";
import { copyVideoFrame, saveVideoFrame } from "../../../lib/videoFrame";
import { getString } from "../../../lib/i18n/index";
import { isLocalMediaId } from "../../../lib/localMediaId";
import type { VolumeFeedback } from "../../../lib/useVolumeFeedback";
import { VolumeFeedbackPill } from "../../ui/VolumeFeedbackPill";
import type { SpeedFeedback } from "../../../lib/useSpeedFeedback";
import { SpeedFeedbackPill } from "../../ui/SpeedFeedbackPill";
import { SeekTotalPill } from "../../ui/SeekTotalPill";
import { youtubeWatchUrl } from "../../../lib/youtubeUrl";
import { LONG_PRESS_MS, shouldStartDrag } from "../../../lib/pointerGesture";
import { useHoldToSpeed, type HoldToSpeed } from "../../../lib/useHoldToSpeed";
import { startWindowDrag } from "../../../lib/api/pip";
import { StatsForNerds } from "../StatsForNerds";
import type { LookAround } from "../SphericalView";
import { seekSideAt, type SeekDirection, type SeekFeedback as SeekFeedbackState } from "../../../lib/seekFeedback";
import { SeekFeedback } from "./SeekFeedback";
import { ZoomReadout } from "./ZoomReadout";
import { listenForZoomInput, wheelZoomFactor } from "../../../lib/gestures/pinch";
import { ctrlWheelAction, type PlayerWheelAction } from "../../../lib/player/wheelAction";
import { newWheelGesture, wheelStep } from "../../../lib/wheelVolume";
import { newWheelGestureState, trackWheelGesture } from "../../../lib/gestures/wheelAxis";
import { ZOOM_STEP } from "../../../lib/player/videoZoom";
import type { VideoZoom } from "../../../lib/player/useVideoZoom";
import { PlayerContextMenu, type PlayerContextMenuItem } from "./PlayerContextMenu";
import { isPopOutWindow } from "../../../lib/api/pip";
import { moveVideoToNewWindow } from "../../../lib/openTarget";
import {
  PLAYER_VIDEO_LAYER_ATTR,
  classifyPlayerPress,
  dismissForPress,
} from "../../../lib/playerMenuDismiss";

const SINGLE_CLICK_DELAY_MS = 220;

type CenterFeedback = {
  id: number;
  icon: "play" | "pause";
};

type ContextMenuState = {
  x: number;
  y: number;
};

type PlayerGestureOverlayProps = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  title?: string;
  src?: string | null;
  isPlaying: boolean;
  playbackRate: PlaybackRate;
  seekFeedback: SeekFeedbackState | null;
  volumeFeedback: VolumeFeedback | null;
  /** The speed a key just set; it takes the volume pill's place. */
  speedFeedback?: SpeedFeedback | null;
  qualityLabel?: string | null;
  mimeType?: string | null;
  bitrate?: number | null;
  captionCount?: number;
  seekIntervalSeconds: number;
  /** Off: a double-click anywhere toggles fullscreen instead of seeking on the sides. */
  doubleClickSeek: boolean;
  /** Null when hold-to-speed-up is off. */
  longPressPlaybackRate: PlaybackRate | null;
  /** The player's own hold-to-speed, shared with its keys; without one the overlay keeps its own. */
  boost?: HoldToSpeed;
  loopEnabled: boolean;
  setPlaybackRate: (playbackRate: PlaybackRate) => void;
  onToggleLoop: () => void;
  togglePlay: () => void;
  toggleFullscreen: () => void;
  togglePictureInPicture: () => void;
  /** Seeks from the video's own position and shows the running total. */
  seekBy: (delta: number) => void;
  onRevealControls: () => void;
  isCompact?: boolean;
  /** In the pop-out window, a press that moves drags the window. */
  canDragWindow?: boolean;
  /** The mini player: `useMiniPlayerDrag` on the frame moves it, from these bubbling moves. */
  canDragFrame?: boolean;
  /** The settings menu, which shares the "one menu at a time" rule with the right-click menu. */
  settingsOpen: boolean;
  onCloseSettings: () => void;
  /** A 360 video's view: a drag looks around instead of moving anything, and the wheel zooms. */
  lookAround?: { current: LookAround | null } | null;
  /** Free zoom: a pinch or Ctrl/Cmd and the wheel zoom, and a drag or two-finger scroll pans once zoomed. */
  zoom?: VideoZoom | null;
  /** Stats for nerds, which the right-click menu and Shift+I both toggle. */
  statsVisible: boolean;
  onToggleStats: () => void;
  /** What a plain wheel over the video does while it isn't zoomed. */
  wheelAction?: PlayerWheelAction;
  /** One volume step from the wheel: -1 is louder, 1 is quieter. */
  onWheelVolume?: (step: -1 | 1) => void;
  /** A sideways two-finger swipe over the unzoomed video moves through it, as in QuickTime Player. */
  swipeToScrub?: boolean;
  /** Another player's time and length; the YouTube player's come from its store. */
  clock?: () => PlayerClock;
  /** Another player's right-click menu in place of the YouTube one; `say` shows a short note over the video. */
  menuGroups?: (say: (label: string) => void) => PlayerContextMenuItem[][];
  /** Told when the right-click menu opens and closes, for a player whose own keys would act on Escape. */
  onContextMenuChange?: (open: boolean) => void;
};

type PlayerClock = { currentTime: number; duration: number };

function youtubeClock(): PlayerClock {
  const { currentTime, duration } = usePlayerStore.getState();
  return { currentTime, duration };
}

const LINE_PX = 33;
const SCRUB_FLUSH_MS = 80;

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}


/** The stats panel follows the playback time itself, so the overlay around it doesn't. */
function PlayerStats(props: Omit<React.ComponentProps<typeof StatsForNerds>, "currentTime" | "duration">) {
  const currentTime = usePlayerStore((state) => Math.floor(state.currentTime));
  const duration = usePlayerStore((state) => state.duration);
  return <StatsForNerds {...props} currentTime={currentTime} duration={duration} />;
}

export const PlayerGestureOverlay: React.FC<PlayerGestureOverlayProps> = ({
  videoRef,
  title,
  src,
  isPlaying,
  playbackRate,
  seekFeedback,
  volumeFeedback,
  speedFeedback,
  qualityLabel,
  mimeType,
  bitrate,
  captionCount,
  seekIntervalSeconds,
  doubleClickSeek,
  longPressPlaybackRate,
  boost: sharedBoost,
  loopEnabled,
  setPlaybackRate,
  onToggleLoop,
  togglePlay,
  toggleFullscreen,
  togglePictureInPicture,
  seekBy,
  onRevealControls,
  isCompact = false,
  canDragWindow = false,
  canDragFrame = false,
  lookAround = null,
  zoom = null,
  statsVisible,
  onToggleStats,
  wheelAction = "scroll",
  onWheelVolume,
  swipeToScrub = false,
  clock = youtubeClock,
  menuGroups: ownMenuGroups,
  onContextMenuChange,
  settingsOpen,
  onCloseSettings,
}) => {
  const [centerFeedback, setCenterFeedback] = useState<CenterFeedback | null>(null);
  // Off only skips the drawing: the seek total still decides whether a click adds another step.
  const animations = useAppSettingsStore((state) => state.values[SETTINGS.PLAYER_FEEDBACK_ANIMATIONS] !== "false");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const ownBoost = useHoldToSpeed(longPressPlaybackRate, setPlaybackRate);
  const boost = sharedBoost ?? ownBoost;
  const boostRef = useRef(boost);
  useEffect(() => {
    boostRef.current = boost;
  }, [boost]);
  const centerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // This press is the one holding the speed up, as opposed to a key.
  const longPressActiveRef = useRef(false);
  const suppressClickRef = useRef(false);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  // The OS takes the pointer for a window drag, so the click that may follow
  // arrives late or never; it is dropped here and forgotten on the next press.
  const draggedRef = useRef(false);
  // A press that closed a menu also eats the click after it, so closing never pauses.
  const menuClosingPressRef = useRef(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const lookFromRef = useRef<{ x: number; y: number } | null>(null);

  // Native and not passive, so a wheel over a 360 video zooms it instead of scrolling the page.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !lookAround) return;
    const onWheel = (event: WheelEvent) => {
      if (!lookAround.current) return;
      event.preventDefault();
      lookAround.current.zoom(event.deltaY);
    };
    layer.addEventListener("wheel", onWheel, { passive: false });
    return () => layer.removeEventListener("wheel", onWheel);
  }, [lookAround]);

  const onWheelVolumeRef = useRef(onWheelVolume);
  onWheelVolumeRef.current = onWheelVolume;
  const seekByRef = useRef(seekBy);
  seekByRef.current = seekBy;
  const clockRef = useRef(clock);
  clockRef.current = clock;

  // A pinch or Ctrl/Cmd and the wheel zooms about the pointer. Once zoomed, a plain two-finger
  // scroll pans the picture, as in Photos and Maps, unless the wheel itself is set to zoom. Unzoomed,
  // the plain wheel does what the "Wheel over the video" setting says; "scroll" leaves it to the page.
  // When the plain wheel zooms, Ctrl/Cmd and the wheel change the volume instead. Outside macOS a
  // trackpad pinch arrives as Ctrl and the wheel, so there it changes the volume too.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || lookAround) return;
    const stopZoom = zoom?.enabled
      ? listenForZoomInput(layer, ({ factor, clientX, clientY, source }) => {
          if (source === "wheel" && ctrlWheelAction(wheelAction) === "volume") return false;
          zoom.zoomBy(factor, clientX, clientY);
          onRevealControls();
          return true;
        })
      : null;
    const volumeGesture = newWheelGesture();
    const scrubGesture = newWheelGestureState();
    let pendingSeconds = 0;
    let flushTimer: number | undefined;
    // Seeks are gathered for a moment, so a swipe doesn't ask the stream for dozens of positions.
    const scrubBy = (px: number) => {
      const { duration } = clockRef.current();
      if (!(duration > 0) || layer.clientWidth <= 0) return;
      // A swipe across the whole video moves through a third of it, and never less than 0.05 s per pixel.
      pendingSeconds += px * Math.max(0.05, duration / (layer.clientWidth * 3));
      if (flushTimer !== undefined) return;
      flushTimer = window.setTimeout(() => {
        flushTimer = undefined;
        seekByRef.current(pendingSeconds);
        pendingSeconds = 0;
        onRevealControls();
      }, SCRUB_FLUSH_MS);
    };
    const changeVolume = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      event.preventDefault();
      const step = wheelStep(volumeGesture, event.deltaY, event.deltaMode, event.timeStamp);
      if (step !== 0) onWheelVolumeRef.current?.(step);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        if (ctrlWheelAction(wheelAction) === "volume") changeVolume(event);
        return;
      }
      const unit = event.deltaMode === 1 ? LINE_PX : 1;
      if (swipeToScrub && !event.shiftKey && !zoom?.isZoomed()) {
        trackWheelGesture(scrubGesture, event.deltaX, event.deltaY, event.deltaMode, event.timeStamp);
        const sideways = scrubGesture.axis === "x" || (scrubGesture.axis === null && Math.abs(event.deltaX) > Math.abs(event.deltaY));
        if (sideways) {
          event.preventDefault();
          // Fingers moving right pull the video back, as dragging a timeline would.
          if (scrubGesture.axis === "x") scrubBy(event.deltaX * unit);
          return;
        }
      }
      if (zoom?.enabled && wheelAction === "zoom") {
        if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
        event.preventDefault();
        zoom.zoomBy(wheelZoomFactor(event.deltaY, event.deltaMode), event.clientX, event.clientY);
        onRevealControls();
        return;
      }
      if (zoom?.isZoomed()) {
        const dx = (event.deltaX || (event.shiftKey ? event.deltaY : 0)) * unit;
        const dy = (event.shiftKey ? 0 : event.deltaY) * unit;
        event.preventDefault();
        zoom.panBy(-dx, -dy);
        return;
      }
      if (wheelAction === "volume") changeVolume(event);
    };
    layer.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stopZoom?.();
      layer.removeEventListener("wheel", onWheel);
      window.clearTimeout(flushTimer);
    };
  }, [lookAround, zoom, wheelAction, swipeToScrub, onRevealControls]);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A second click can arrive after the first one's toggle fired, and then has to undo it.
  const toggledByFirstClickRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const seekSide = (direction: SeekDirection) =>
    seekBy(direction === "forward" ? seekIntervalSeconds : -seekIntervalSeconds);

  const clearClickTimer = () => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!centerFeedback) return;
    if (centerTimerRef.current) clearTimeout(centerTimerRef.current);
    centerTimerRef.current = setTimeout(() => setCenterFeedback(null), 1400);
    return () => {
      if (centerTimerRef.current) clearTimeout(centerTimerRef.current);
    };
  }, [centerFeedback]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (longPressActiveRef.current) boostRef.current.stop();
      clearClickTimer();
    };
  }, []);

  const showCopied = (label: string) => {
    setCopiedLabel(label);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedLabel(null), 1400);
  };

  const copyVideoUrl = async (includeTime: boolean) => {
    const videoId = usePlayerStore.getState().currentVideo?.id;
    if (!videoId) return;
    const copied = await copyText(youtubeWatchUrl(videoId, includeTime ? usePlayerStore.getState().currentTime : undefined));
    showCopied(
      getString(!copied ? "player_url_copy_failed" : includeTime ? "player_timed_url_copied" : "player_video_url_copied"),
    );
  };

  const restorePlaybackRate = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (longPressActiveRef.current) {
      boost.stop();
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }

    longPressActiveRef.current = false;
    pressStartRef.current = null;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    lookFromRef.current = null;
    clearClickTimer();
    onRevealControls();
    menuClosingPressRef.current = Boolean(contextMenu) || settingsOpen;
    if (menuClosingPressRef.current) {
      setContextMenu(null);
      onCloseSettings();
      return;
    }
    draggedRef.current = false;
    pressStartRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);

    if (longPressPlaybackRate === null) return;
    longPressTimerRef.current = setTimeout(() => {
      if (!boost.start(playbackRate)) return;
      longPressActiveRef.current = true;
      onRevealControls();
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = pressStartRef.current;
    if (!start) return;
    const view = lookAround?.current;
    // A zoomed video pans under the drag, even in the pop-out window, which otherwise moves.
    const pansZoom = !view && !canDragFrame && zoom?.isZoomed() === true;
    if ((view && !canDragFrame && !canDragWindow) || pansZoom) {
      const from = lookFromRef.current;
      if (!from) {
        if (!shouldStartDrag({ canDrag: true, boosting: longPressActiveRef.current, dx: event.clientX - start.x, dy: event.clientY - start.y })) return;
        restorePlaybackRate();
        // Ending a long press forgets the press; a look-around drag keeps it until the pointer is up.
        pressStartRef.current = start;
        draggedRef.current = true;
      }
      const last = from ?? start;
      if (view) view.drag(event.clientX - last.x, event.clientY - last.y);
      else zoom?.panBy(event.clientX - last.x, event.clientY - last.y);
      lookFromRef.current = { x: event.clientX, y: event.clientY };
      return;
    }
    // A press that sped playback up stays a speed-up, so the frame never hears it moved.
    if (canDragFrame && longPressActiveRef.current) {
      event.stopPropagation();
      return;
    }
    const drag = shouldStartDrag({
      canDrag: canDragWindow || canDragFrame,
      boosting: longPressActiveRef.current,
      dx: event.clientX - start.x,
      dy: event.clientY - start.y,
    });
    if (!drag) return;
    restorePlaybackRate();
    draggedRef.current = true;
    if (canDragFrame) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    void startWindowDrag().catch(() => {});
  };

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (draggedRef.current) {
      draggedRef.current = false;
      clearClickTimer();
      return;
    }
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      clearClickTimer();
      return;
    }
    if (menuClosingPressRef.current) {
      menuClosingPressRef.current = false;
      clearClickTimer();
      return;
    }

    // As on Android, every click after a double-click on the same side adds another step:
    // a third click in the burst, or a single click on the side whose total is still showing.
    if (doubleClickSeek) {
      const rect = event.currentTarget.getBoundingClientRect();
      const side = seekSideAt(event.clientX - rect.left, rect.width);
      const sideShowing = seekFeedback?.visible === true && seekFeedback.direction === side;
      if (side && (event.detail > 2 || (event.detail === 1 && sideShowing))) {
        clearClickTimer();
        toggledByFirstClickRef.current = false;
        seekSide(side);
        onRevealControls();
        return;
      }
    }

    if (event.detail > 1) {
      clearClickTimer();
      if (toggledByFirstClickRef.current) {
        toggledByFirstClickRef.current = false;
        togglePlay();
        setCenterFeedback(null);
      }
      return;
    }

    clearClickTimer();
    toggledByFirstClickRef.current = false;
    clickTimerRef.current = setTimeout(() => {
      clickTimerRef.current = null;
      toggledByFirstClickRef.current = true;
      togglePlay();
      setCenterFeedback({
        id: Date.now(),
        icon: isPlayingRef.current ? "play" : "pause",
      });
      onRevealControls();
    }, SINGLE_CLICK_DELAY_MS);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    clearClickTimer();
    // Some engines repeat dblclick on every even click; the click handler already counted those.
    if (event.detail > 2) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const side = doubleClickSeek ? seekSideAt(event.clientX - rect.left, rect.width) : null;
    if (side) seekSide(side);
    else toggleFullscreen();
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    clearClickTimer();
    restorePlaybackRate();
    onCloseSettings();
    const rect = event.currentTarget.getBoundingClientRect();
    setContextMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    onRevealControls();
  };

  const runMenuAction = async (item: PlayerContextMenuItem) => {
    setContextMenu(null);
    await item.action();
  };

  const contextMenuOpen = contextMenu !== null;
  useEffect(() => {
    onContextMenuChange?.(contextMenuOpen);
  }, [contextMenuOpen, onContextMenuChange]);

  // Opening the settings menu closes this one: one player menu at a time.
  useEffect(() => {
    if (settingsOpen) setContextMenu(null);
  }, [settingsOpen]);

  // Presses on the video are handled above; this catches the control bar, the rest of the
  // window, and Escape, which closes the menu before it can leave fullscreen.
  const anyMenuOpen = settingsOpen || contextMenu !== null;
  useEffect(() => {
    if (!anyMenuOpen) return;
    const onPress = (event: PointerEvent) => {
      const press = classifyPlayerPress(event.target);
      if (press === "video") return;
      const dismissal = dismissForPress(press, { settings: settingsOpen, context: contextMenu !== null });
      if (dismissal.closeSettings) onCloseSettings();
      if (dismissal.closeContext) setContextMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setContextMenu(null);
      onCloseSettings();
    };
    // Fullscreen, theater mode or the mini player resize the player under an open menu.
    let observedOnce = false;
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (!observedOnce) {
        observedOnce = true;
        return;
      }
      setContextMenu(null);
      onCloseSettings();
    });
    if (layerRef.current) resize?.observe(layerRef.current);
    document.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      resize?.disconnect();
      document.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [anyMenuOpen, settingsOpen, contextMenu, onCloseSettings]);

  const copyDebugInfo = async () => {
    const video = videoRef.current;
    const { currentTime, duration } = clockRef.current();
    const copied = await copyText(JSON.stringify({
      title,
      src,
      currentTime: formatTime(currentTime),
      duration: formatTime(duration),
      playbackRate,
      readyState: video?.readyState,
      networkState: video?.networkState,
      resolution: video ? `${video.videoWidth}x${video.videoHeight}` : null,
    }, null, 2));
    showCopied(getString(copied ? "player_debug_info_copied" : "player_debug_info_copy_failed"));
  };

  const menuGroups: PlayerContextMenuItem[][] = ownMenuGroups ? ownMenuGroups(showCopied) : [
    [
      {
        label: getString(loopEnabled ? "player_menu_loop_on" : "player_menu_loop"),
        icon: <Repeat1 size={18} />,
        action: onToggleLoop,
      },
      { label: getString("player_menu_miniplayer"), icon: <PictureInPicture2 size={18} />, action: togglePictureInPicture },
      // The pop-out player is already a window of its own.
      ...(isPopOutWindow()
        ? []
        : [{ label: getString("move_to_new_window"), icon: <AppWindow size={18} />, action: moveVideoToNewWindow }]),
    ],
    // A file on this computer has no link to copy.
    ...(isLocalMediaId(usePlayerStore.getState().currentVideo?.id)
      ? []
      : [[
          { label: getString("player_menu_copy_url"), icon: <Link size={18} />, action: () => copyVideoUrl(false) },
          { label: getString("player_menu_copy_url_at_time"), icon: <Link size={18} />, action: () => copyVideoUrl(true) },
        ]]),
    ...(zoom?.enabled
      ? [[
          { label: getString("player_menu_zoom_in"), icon: <ZoomIn size={18} />, action: () => zoom.zoomBy(ZOOM_STEP) },
          ...(zoom.zoomed
            ? [
                { label: getString("player_menu_zoom_out"), icon: <ZoomOut size={18} />, action: () => zoom.zoomBy(1 / ZOOM_STEP) },
                { label: getString("player_menu_zoom_reset"), icon: <RotateCcw size={18} />, action: zoom.reset },
              ]
            : []),
        ]]
      : []),
    // A zoomed video copies and saves the part on screen.
    [
      {
        label: getString("player_menu_copy_frame"),
        icon: <Camera size={18} />,
        action: () => copyVideoFrame(videoRef.current, zoom?.visibleRect() ?? null, showCopied),
      },
      {
        label: getString("player_menu_save_frame"),
        icon: <ImageDown size={18} />,
        action: () => saveVideoFrame(videoRef.current, zoom?.visibleRect() ?? null, title, showCopied),
      },
    ],
    [
      { label: getString("player_menu_stats"), icon: <Info size={18} />, action: onToggleStats },
      { label: getString("player_menu_copy_debug"), icon: <Bug size={18} />, action: copyDebugInfo },
    ],
  ];

  return (
    <>
      <div
        ref={layerRef}
        {...{ [PLAYER_VIDEO_LAYER_ATTR]: "" }}
        className={`absolute inset-0 z-[15] ${canDragFrame || zoom?.zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-default"}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={restorePlaybackRate}
        onPointerCancel={restorePlaybackRate}
        onPointerLeave={restorePlaybackRate}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />

      {animations && centerFeedback && (
        <div
          key={centerFeedback.id}
          className="pointer-events-none absolute inset-0 z-30 grid place-items-center"
        >
          <div
            className={`grid place-items-center rounded-full bg-chrome-black/60 text-chrome-white animate-player-feedback ${
              isCompact ? "h-16 w-16" : "h-28 w-28"
            }`}
          >
            {centerFeedback.icon === "play" ? (
              <Play size={isCompact ? 30 : 62} fill="currentColor" className="ml-1" />
            ) : (
              <Pause size={isCompact ? 30 : 62} fill="currentColor" />
            )}
          </div>
        </div>
      )}

      {boost.boosting && (
        <div className="pointer-events-none absolute left-1/2 top-8 z-30 -translate-x-1/2 rounded-full bg-chrome-black/60 px-5 py-2 text-sm font-bold text-chrome-white animate-fade-in">
          {longPressPlaybackRate}x
        </div>
      )}

      {volumeFeedback && (
        <VolumeFeedbackPill feedback={volumeFeedback} tone="video" className="absolute left-1/2 top-8 z-30 -translate-x-1/2" />
      )}

      {speedFeedback && <SpeedFeedbackPill feedback={speedFeedback} className="absolute left-1/2 top-8 z-30 -translate-x-1/2" />}

      {seekFeedback &&
        (animations ? (
          <SeekFeedback feedback={seekFeedback} compact={isCompact} />
        ) : (
          <SeekTotalPill feedback={seekFeedback} className="absolute left-1/2 top-8 z-30 -translate-x-1/2" />
        ))}

      {zoom?.enabled && <ZoomReadout zoom={zoom} />}

      {contextMenu && (
        <PlayerContextMenu at={contextMenu} groups={menuGroups} onSelect={(item) => void runMenuAction(item)} />
      )}

      {copiedLabel && (
        <div className="pointer-events-none absolute left-1/2 top-8 z-50 -translate-x-1/2 rounded-full bg-chrome-black/80 px-4 py-2 text-xs font-bold text-chrome-white animate-fade-in">
          {copiedLabel}
        </div>
      )}

      {statsVisible && (
        <PlayerStats
          videoRef={videoRef}
          playbackRate={playbackRate}
          qualityLabel={qualityLabel}
          mimeType={mimeType}
          bitrate={bitrate}
          captionCount={captionCount}
          compact={isCompact}
          className="right-5 top-5"
        />
      )}
    </>
  );
};

export default PlayerGestureOverlay;
