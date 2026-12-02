import { useCallback, type RefObject } from "react";
import { Bug, Camera, ImageDown, ListVideo, Repeat1, RotateCcw, Server, ZoomIn, ZoomOut } from "lucide-react";

import { copyText } from "../../../lib/clipboard";
import { useTrackpadGesturesEnabled } from "../../../lib/gestures/trackpadGestures";
import { getString } from "../../../lib/i18n/index";
import type { VideoZoom } from "../../../lib/player/useVideoZoom";
import { ZOOM_STEP } from "../../../lib/player/videoZoom";
import { playerWheelAction } from "../../../lib/player/wheelAction";
import { longPressRate } from "../../../lib/pointerGesture";
import type { SeekFeedback } from "../../../lib/seekFeedback";
import { SETTINGS } from "../../../lib/settings/schema";
import type { VolumeFeedback } from "../../../lib/useVolumeFeedback";
import { copyVideoFrame, saveVideoFrame } from "../../../lib/videoFrame";
import { useAppSettingsStore } from "../../../store/useAppSettingsStore";
import { useTitlePlayerStore } from "../../../store/useTitlePlayerStore";
import { PlayerGestureOverlay } from "../../player/gesture/overlay";
import type { PlayerContextMenuItem } from "../../player/gesture/PlayerContextMenu";

export interface TitleGesturesProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** The movie, or the show and episode, for a saved frame's file name. */
  frameName: string;
  playing: boolean;
  seekStep: number;
  seekFeedback: SeekFeedback | null;
  volumeFeedback: VolumeFeedback | null;
  seekBy: (delta: number) => void;
  onWheelVolume: (step: -1 | 1) => void;
  loop: boolean;
  onToggleLoop: () => void;
  onTogglePlay: () => void;
  onToggleFullscreen: () => void;
  onTogglePip: (() => void) | null;
  onRevealControls: () => void;
  settingsOpen: boolean;
  onCloseSettings: () => void;
  /** Opens the settings menu on its sources; null for a saved copy. */
  onSwitchSource: (() => void) | null;
  /** Opens the episode list; null for a movie. */
  onEpisodes: (() => void) | null;
  debugInfo: () => string;
  /** Free zoom and pan, as in the YouTube player. */
  zoom: VideoZoom;
  onContextMenuChange: (open: boolean) => void;
}

const NOTHING = () => undefined;

/**
 * The YouTube player's clicks, holds, swipes and wheel over the Movies & TV video, under the same
 * settings, with a right-click menu of this player's own: nothing in it leads back to YouTube.
 */
export function TitleGestures(props: TitleGesturesProps) {
  const { videoRef, frameName, onSwitchSource, onEpisodes, debugInfo, zoom } = props;
  const speed = useTitlePlayerStore((s) => s.speed);
  const longPress = useAppSettingsStore((s) => longPressRate(s.values[SETTINGS.LONG_PRESS_PLAYBACK_SPEED] ?? "2.0"));
  const doubleClickSeek = useAppSettingsStore((s) => s.values[SETTINGS.DOUBLE_CLICK_SEEK_ENABLED] !== "false");
  const wheelAction = useAppSettingsStore((s) => playerWheelAction(s.values[SETTINGS.PLAYER_WHEEL_ACTION]));
  const trackpadGestures = useTrackpadGesturesEnabled();

  const setSpeed = useCallback((rate: number) => useTitlePlayerStore.getState().setSpeed(rate), []);
  const clock = useCallback(() => {
    const video = videoRef.current;
    return { currentTime: video?.currentTime ?? 0, duration: video && Number.isFinite(video.duration) ? video.duration : 0 };
  }, [videoRef]);

  const menuGroups = useCallback(
    (say: (label: string) => void): PlayerContextMenuItem[][] => [
      [
        { label: getString(props.loop ? "player_menu_loop_on" : "player_menu_loop"), icon: <Repeat1 size={18} />, action: props.onToggleLoop },
        ...(onSwitchSource ? [{ label: getString("titles_player_switch_source"), icon: <Server size={18} />, action: onSwitchSource }] : []),
        ...(onEpisodes ? [{ label: getString("titles_player_episodes"), icon: <ListVideo size={18} />, action: onEpisodes }] : []),
      ],
      [
        { label: getString("player_menu_zoom_in"), icon: <ZoomIn size={18} />, action: () => zoom.zoomBy(ZOOM_STEP) },
        ...(zoom.zoomed
          ? [
              { label: getString("player_menu_zoom_out"), icon: <ZoomOut size={18} />, action: () => zoom.zoomBy(1 / ZOOM_STEP) },
              { label: getString("player_menu_zoom_reset"), icon: <RotateCcw size={18} />, action: zoom.reset },
            ]
          : []),
      ],
      // A zoomed video copies and saves the part on screen.
      [
        { label: getString("player_menu_copy_frame"), icon: <Camera size={18} />, action: () => copyVideoFrame(videoRef.current, zoom.visibleRect(), say) },
        { label: getString("player_menu_save_frame"), icon: <ImageDown size={18} />, action: () => saveVideoFrame(videoRef.current, zoom.visibleRect(), frameName, say) },
      ],
      [
        {
          label: getString("player_menu_copy_debug"),
          icon: <Bug size={18} />,
          action: async () => say(getString((await copyText(debugInfo())) ? "player_debug_info_copied" : "player_debug_info_copy_failed")),
        },
      ],
    ],
    [props.loop, props.onToggleLoop, onSwitchSource, onEpisodes, videoRef, frameName, debugInfo, zoom],
  );

  return (
    <PlayerGestureOverlay
      videoRef={videoRef}
      isPlaying={props.playing}
      playbackRate={speed}
      seekFeedback={props.seekFeedback}
      volumeFeedback={props.volumeFeedback}
      seekIntervalSeconds={props.seekStep}
      doubleClickSeek={doubleClickSeek}
      longPressPlaybackRate={longPress}
      loopEnabled={props.loop}
      setPlaybackRate={setSpeed}
      onToggleLoop={props.onToggleLoop}
      togglePlay={props.onTogglePlay}
      toggleFullscreen={props.onToggleFullscreen}
      togglePictureInPicture={props.onTogglePip ?? NOTHING}
      seekBy={props.seekBy}
      onRevealControls={props.onRevealControls}
      settingsOpen={props.settingsOpen}
      onCloseSettings={props.onCloseSettings}
      statsVisible={false}
      onToggleStats={NOTHING}
      wheelAction={wheelAction}
      onWheelVolume={props.onWheelVolume}
      swipeToScrub={trackpadGestures}
      zoom={zoom}
      clock={clock}
      menuGroups={menuGroups}
      onContextMenuChange={props.onContextMenuChange}
    />
  );
}
