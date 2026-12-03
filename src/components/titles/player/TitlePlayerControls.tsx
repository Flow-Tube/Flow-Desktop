import { useState, type ReactNode } from "react";
import type { SubtitleChoice } from "../../../lib/api/mediaExt";
import type { SkipMark } from "../../../lib/api/titles";
import { Captions, ListVideo, Maximize2, Minimize2, Pause, PictureInPicture2, Play, Settings as SettingsIcon, SkipForward, Volume1, Volume2, VolumeX } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { controlsShade, controlsShadeClasses } from "../../../lib/player/controlsShade";
import { SETTINGS } from "../../../lib/settings/schema";
import { formatPlayerTime } from "../../../lib/titles/playerTime";
import { PLAYER_MENU_OWNER_ATTR } from "../../../lib/playerMenuDismiss";
import type { QualityList, TitleTracks } from "../../../lib/titles/useTitlePlayback";
import type { TitleVideoState } from "../../../lib/titles/useTitleVideoState";
import { useAppSettingsStore } from "../../../store/useAppSettingsStore";
import { Slider } from "../../ui/Slider";
import { useTrackpadGesturesEnabled } from "../../../lib/gestures/trackpadGestures";
import { useWheelSeek } from "../../../lib/useWheelSeek";
import { useWheelVolume } from "../../../lib/useWheelVolume";
import { TitleSeekBar } from "./TitleSeekBar";
import { TitleSettingsMenu, qualityValue, type SubtitleFiles, type TitleSettingsPane } from "./TitleSettingsMenu";

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export interface TitlePlayerControlsProps {
  /** Intro, recap and credits, for the seek bar. */
  marks: SkipMark[];
  shown: boolean;
  state: TitleVideoState;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onScrubbing: (scrubbing: boolean) => void;
  /** Seconds the wheel over the seek bar moves, the same as a seek key. */
  seekStep: number;
  volume: number;
  muted: boolean;
  onVolume: (volume: number) => void;
  onToggleMute: () => void;
  /** Present when there is a next episode. */
  onNext: (() => void) | null;
  /** Opens the episode panel; `null` for a movie. */
  onEpisodes: (() => void) | null;
  episodesOpen: boolean;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onTogglePip: (() => void) | null;
  qualities: QualityList;
  onQuality: (id: string) => void;
  tracks: TitleTracks;
  onAudio: (id: string) => void;
  onSubtitle: (id: string | null) => void;
  external: Array<{ lang: string; files: SubtitleChoice[] }>;
  onExternal: (choice: SubtitleChoice) => void;
  subtitleFiles: SubtitleFiles;
  ambient: boolean;
  onAmbient: (on: boolean) => void;
  subtitleOffset: number;
  onSubtitleOffset: (seconds: number) => void;
  source: { label: string; pane: ReactNode } | null;
  /** The Download button, when what plays can be saved. */
  download: ReactNode | null;
  speed: number;
  onSpeed: (speed: number) => void;
  menu: { open: boolean; pane: TitleSettingsPane };
  onMenu: (menu: { open: boolean; pane: TitleSettingsPane }) => void;
}

/**
 * The Movies & TV player's controls, laid out like the YouTube player's (FlowPlayerControls): the
 * seek bar over a row with play, volume and time on the left and the menu buttons in a pill on the
 * right. The options are this player's own.
 */
export function TitlePlayerControls(props: TitlePlayerControlsProps) {
  const { shown, state, menu, onMenu } = props;
  const shade = controlsShadeClasses(controlsShade(useAppSettingsStore((s) => s.values[SETTINGS.PLAYER_CONTROLS_SHADE])));
  const fade = cx("transition-opacity duration-200", shown ? "opacity-100" : "opacity-0");
  const [remaining, setRemaining] = useState(false);
  const toggleMenu = (pane: TitleSettingsPane) =>
    onMenu(menu.open && menu.pane === pane ? { open: false, pane: "root" } : { open: true, pane });
  const level = props.muted ? 0 : props.volume;
  // The wheel over the volume control and the seek bar, as in the YouTube player.
  const volumeWheelRef = useWheelVolume({
    volume: props.volume,
    muted: props.muted,
    onVolumeChange: props.onVolume,
    onUnmute: props.onToggleMute,
  });
  const trackpadGestures = useTrackpadGesturesEnabled();
  const seekWheelRef = useWheelSeek({
    enabled: trackpadGestures,
    step: props.seekStep,
    duration: state.duration,
    seekTo: props.onSeek,
    currentTime: () => state.currentTime,
  });
  const time = remaining && state.duration > 0 ? `-${formatPlayerTime(state.duration - state.currentTime)}` : formatPlayerTime(state.currentTime);

  return (
    <>
      <div dir="ltr" className="pointer-events-none absolute inset-0 z-20 flex h-full w-full flex-col justify-end px-3 pb-3 pt-24 sm:px-5 sm:pb-4">
        {shade.scrim ? <div className={cx("absolute inset-x-0 bottom-0 -z-10 h-[clamp(7rem,38%,12rem)] max-h-full bg-gradient-to-t to-transparent", shade.scrim, fade)} /> : null}
        <div className={cx("pointer-events-auto", !shown && "pointer-events-none")} onClick={(event) => event.stopPropagation()}>
          <div ref={seekWheelRef} className={fade}>
            <TitleSeekBar
              currentTime={state.currentTime}
              duration={state.duration}
              bufferedEnd={state.bufferedEnd}
              trackClass={shade.track}
              marks={props.marks}
              onSeek={props.onSeek}
              onScrubbing={props.onScrubbing}
            />
          </div>

          <div className={cx("flex items-center justify-between gap-3", fade)}>
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                title={getString(state.playing ? "titles_player_pause" : "titles_play")}
                aria-label={getString(state.playing ? "titles_player_pause" : "titles_play")}
                onClick={props.onTogglePlay}
                className={cx("grid h-10 w-10 place-items-center rounded-full text-chrome-white transition-transform hover:bg-chrome-white/10 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", shade.pill)}
              >
                {state.playing ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-0.5" />}
              </button>
              {props.onNext ? (
                <button
                  type="button"
                  title={getString("titles_player_next_episode")}
                  aria-label={getString("titles_player_next_episode")}
                  onClick={props.onNext}
                  className={cx("grid h-7 w-7 place-items-center rounded-full text-chrome-white hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", shade.bare)}
                >
                  <SkipForward size={19} fill="currentColor" />
                </button>
              ) : null}

              <div ref={volumeWheelRef} className={cx("group/volume hidden items-center rounded-full hover:pr-2 sm:flex", shade.pill)}>
                <button
                  type="button"
                  title={getString("music_mute")}
                  aria-label={getString("music_mute")}
                  onClick={props.onToggleMute}
                  className="grid h-7 w-7 place-items-center rounded-full text-chrome-white hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {level === 0 ? <VolumeX size={19} /> : level < 0.55 ? <Volume1 size={19} /> : <Volume2 size={19} />}
                </button>
                <div className="w-0 overflow-hidden opacity-0 transition-all group-focus-within/volume:w-20 group-focus-within/volume:opacity-100 group-hover/volume:w-20 group-hover/volume:opacity-100">
                  <Slider aria-label={getString("music_volume")} min={0} max={1} step={0.01} value={level} onChange={props.onVolume} />
                </div>
              </div>

              <button
                type="button"
                title={getString("player_time_toggle")}
                onClick={() => setRemaining((value) => !value)}
                className={cx("ml-1 whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold tabular-nums text-chrome-white sm:text-sm", shade.pill)}
              >
                {time} <span className="text-chrome-zinc-400">/</span> {formatPlayerTime(state.duration)}
              </button>
            </div>

            <div className={cx("flex items-center gap-1 rounded-full px-1 py-1 text-chrome-white sm:gap-2", shade.pill)}>
              {props.qualities.options.length > 1 ? (
                <button
                  type="button"
                  {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
                  title={getString("player_menu_quality")}
                  onClick={() => toggleMenu("quality")}
                  className="hidden h-7 items-center rounded-full px-2 text-xs font-bold hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:flex"
                >
                  {qualityValue(props.qualities)}
                </button>
              ) : null}
              {props.onEpisodes ? (
                <button
                  type="button"
                  title={getString("titles_player_episodes")}
                  aria-label={getString("titles_player_episodes")}
                  aria-expanded={props.episodesOpen}
                  onClick={props.onEpisodes}
                  className={cx(
                    "flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-semibold hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    props.episodesOpen && "text-primary/90",
                  )}
                >
                  <ListVideo size={18} />
                  <span className="hidden sm:inline">{getString("titles_player_episodes")}</span>
                </button>
              ) : null}
              {props.download}
              <button
                type="button"
                {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
                title={getString("player_menu_captions")}
                aria-label={getString("player_menu_captions")}
                onClick={() => toggleMenu("subtitles")}
                className={cx(
                  "grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  props.tracks.subtitleId !== null && "text-primary/90",
                )}
              >
                <Captions size={19} />
              </button>
              <button
                type="button"
                {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
                title={getString("player_menu_settings")}
                aria-label={getString("player_menu_settings")}
                aria-expanded={menu.open}
                onClick={() => onMenu({ open: !menu.open, pane: "root" })}
                className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <SettingsIcon size={19} className={menu.open ? "rotate-90 text-primary/90 transition-transform" : "transition-transform"} />
              </button>
              {props.onTogglePip ? (
                <button
                  type="button"
                  title={getString("player_picture_in_picture")}
                  aria-label={getString("player_picture_in_picture")}
                  onClick={props.onTogglePip}
                  className="hidden h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:grid"
                >
                  <PictureInPicture2 size={19} />
                </button>
              ) : null}
              <button
                type="button"
                title={getString("player_fullscreen")}
                aria-label={getString("player_fullscreen")}
                onClick={props.onToggleFullscreen}
                className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {props.fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      <TitleSettingsMenu
        open={menu.open}
        pane={menu.pane}
        onPaneChange={(pane) => onMenu({ open: true, pane })}
        onClose={() => onMenu({ open: false, pane: "root" })}
        qualities={props.qualities}
        onQuality={props.onQuality}
        tracks={props.tracks}
        onAudio={props.onAudio}
        onSubtitle={props.onSubtitle}
        external={props.external}
        onExternal={props.onExternal}
        subtitleFiles={props.subtitleFiles}
        ambient={props.ambient}
        onAmbient={props.onAmbient}
        subtitleOffset={props.subtitleOffset}
        onSubtitleOffset={props.onSubtitleOffset}
        source={props.source}
        speed={props.speed}
        onSpeed={props.onSpeed}
      />
    </>
  );
}
