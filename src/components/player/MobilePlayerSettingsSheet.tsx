import { useState, type ReactNode } from "react";
import {
  Activity,
  AudioLines,
  Captions,
  ChevronRight,
  FastForward,
  Gauge,
  HardDrive,
  Monitor,
  Moon,
  Move3d,
  PictureInPicture2,
  Repeat1,
  Rotate3d,
  Scaling,
  Shield,
  Sliders,
  SlidersHorizontal,
  SkipForward,
  StickyNote,
  SunDim,
  Volume2,
  Wifi,
  ZoomIn,
} from "lucide-react";
import { AmbientModeIcon } from "../ui/AmbientModeIcon";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { PlayOnPopover } from "../playon/PlayOnPopover";
import { SleepTimerLabel } from "../sleep/SleepTimerLabel";
import { SleepTimerPanel } from "../sleep/SleepTimerPanel";
import { MobileWatchSheet } from "../watch/MobileWatchSheet";
import { SubtitleCustomizer } from "./SubtitleCustomizer";
import { AddSubtitleFileRow, RemoveSubtitleFileButton, SubtitleTimingRow } from "./SubtitleFilesRows";
import { CheckRow } from "./CheckRow";
import { MobileQualityPane, autoQualityLabel, useOfferedQualities, useShownQuality } from "./MobileQualityPane";
import { speedLabel, type ResizeMenu, type SettingsPane } from "./PlayerSettingsMenu";
import { getString } from "../../lib/i18n/index";
import { formatTime } from "../../lib/musicFormat";
import { isLocalCaption, localCaptionPath } from "../../lib/captionText";
import { useBoolPref } from "../../lib/usePreference";
import { useEqActive } from "../../lib/audio/eq/useEqualizer";
import { useVideoEqAvailable } from "../../lib/audio/useVideoEqAvailable";
import { useLookSpeed } from "../../lib/spherical/useLookSpeed";
import { LOOK_SPEEDS } from "../../lib/spherical/view";
import { VIDEO_FITS, VIDEO_FIT_LABELS } from "../../lib/videoFit";
import { codecQualityLabel } from "../../lib/nativeQualityMenu";
import { nativePipPlatform, playerVideo, toggleNativePip } from "../../lib/nativePip";
import {
  useActiveVideoPlaybackSource,
  useDownloadedVideoPlaybackMode,
} from "../../lib/downloadedVideoPlayback";
import { useDownloadedVideoRecord } from "../../lib/useDownloads";
import { SETTINGS } from "../../lib/settings/schema";
import { profileStorage } from "../../lib/storage/profileStorage";
import { useEqStore } from "../../store/useEqStore";
import { useNotesStore } from "../../store/useNotesStore";
import { usePlayerStore, type PlaybackRate } from "../../store/usePlayerStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useUiStore } from "../../store/useUiStore";
import { FLOW_TOGGLE_STATS_EVENT, useWatchSheetStore } from "../../store/useWatchSheetStore";
import type { AudioTrack, CaptionTrack, StreamVariant } from "../../types/video";

const SKIP_SILENCE_KEY = "flow_ios_skip_silence";

function readSkipSilence(): boolean {
  try {
    return profileStorage.getItem(SKIP_SILENCE_KEY) === "true";
  } catch {
    return false;
  }
}

export interface MobilePlayerSettingsSheetProps {
  qualities: StreamVariant[];
  selectedQualityId: string;
  onSelectQuality?: (variant: StreamVariant | "auto") => void;
  captions: CaptionTrack[];
  selectedCaptionId: string;
  setSelectedCaptionId: (id: string) => void;
  audioTracks: AudioTrack[];
  selectedAudioTrackId?: string | null;
  setSelectedAudioTrackId: (id: string | null) => void;
  speedOptions: PlaybackRate[];
  speedSliderEnabled: boolean;
  playbackRate: PlaybackRate;
  onSelectPlaybackRate: (rate: PlaybackRate) => void;
  spherical?: { shown: boolean; onToggle: (shown: boolean) => void } | null;
  loop?: { on: boolean; onToggle: () => void } | null;
  resize?: ResizeMenu | null;
}

const SUBPANE_TITLE = {
  quality: "player_menu_quality",
  speed: "player_menu_speed",
  audio: "player_menu_audio",
  captions: "player_menu_subtitles",
  "captions-translate": "player_captions_auto_translate",
  "captions-customize": "player_menu_subtitle_style",
  sleep: "sleep_timer",
  resize: "player_menu_resize",
  "look-speed": "player_settings_spherical_drag_speed",
} as const;

/**
 * Flow Android-style Player Settings (and Sleep Timer) sheet docked directly beneath the sticky
 * video player. Combines all Flow Android settings (Video, Playback, Note, Audio Settings,
 * Captions, Display) with all Flow Desktop player features (Quality tiers, Speed slider, Loop,
 * Autoplay, SponsorBlock, Sleep Timer, Note at timestamp, Audio Tracks, Equalizer, Skip Silence,
 * Normalize volume, Captions + Customizer + Local subtitle files, Resize/Zoom, Ambient mode/glow,
 * 360° view, Stats for nerds).
 */
export function MobilePlayerSettingsSheet({
  qualities,
  selectedQualityId,
  onSelectQuality,
  captions,
  selectedCaptionId,
  setSelectedCaptionId,
  audioTracks,
  selectedAudioTrackId,
  setSelectedAudioTrackId,
  speedOptions,
  speedSliderEnabled,
  playbackRate,
  onSelectPlaybackRate,
  spherical = null,
  loop = null,
  resize = null,
}: MobilePlayerSettingsSheetProps) {
  const activeSheet = useWatchSheetStore((s) => s.activeSheet);
  const pane = useWatchSheetStore((s) => s.settingsPane);
  const setPane = useWatchSheetStore((s) => s.setSettingsPane);
  const closeSheet = useWatchSheetStore((s) => s.closeSheet);
  const isSleepOnly = activeSheet === "sleep";
  const isPlayOn = activeSheet === "playon";
  const open = activeSheet === "settings" || isSleepOnly || isPlayOn;
  const offeredQualities = useOfferedQualities(qualities);
  const selectedVariant = offeredQualities.find((variant) => variant.id === selectedQualityId) ?? null;
  const shownQuality = useShownQuality(offeredQualities, open);

  const currentVideo = usePlayerStore((s) => s.currentVideo);
  const currentTime = usePlayerStore((s) => Math.floor(s.currentTime));
  const downloadedRecord = useDownloadedVideoRecord(currentVideo?.id);
  const [downloadedPlaybackMode, setDownloadedPlaybackMode] = useDownloadedVideoPlaybackMode();
  const activePlaybackSource = useActiveVideoPlaybackSource(currentVideo?.id);
  const playingOffline =
    !!downloadedRecord && (activePlaybackSource ? activePlaybackSource !== "stream" : downloadedPlaybackMode === "offline");
  const sourceDescriptionKey =
    activePlaybackSource === "offline-fallback"
      ? "ios_player_source_offline_fallback_desc"
      : playingOffline
        ? "ios_player_source_offline_desc"
        : "ios_player_source_stream_desc";
  const videoFit = usePlayerStore((s) => s.videoFit);
  const setVideoFit = usePlayerStore((s) => s.setVideoFit);
  const sponsorBlockSegments = usePlayerStore((s) => s.sponsorBlockSegments);

  const sponsorBlockEnabled = useSettingsStore((s) => s.sponsorBlockEnabled);
  const setSponsorBlockEnabled = useSettingsStore((s) => s.setSponsorBlockEnabled);

  const [autoplayEnabled, setAutoplayEnabled] = useBoolPref(SETTINGS.AUTOPLAY_ENABLED, true);
  const [stableVolume, setStableVolume] = useBoolPref(SETTINGS.STABLE_VOLUME_ENABLED, false);
  const [ambientMode, setAmbientMode] = useBoolPref(SETTINGS.AMBIENT_MODE_ENABLED, false);
  const [ambientGlow, setAmbientGlow] = useBoolPref(SETTINGS.AMBIENT_GLOW_ENABLED, false);

  const [skipSilence, setSkipSilenceState] = useState(readSkipSilence);
  const toggleSkipSilence = (next: boolean) => {
    setSkipSilenceState(next);
    try {
      profileStorage.setItem(SKIP_SILENCE_KEY, String(next));
    } catch {}
  };

  const [lookSpeed, setLookSpeed] = useLookSpeed();
  const eqActive = useEqActive();
  const eqAvailable = useVideoEqAvailable();
  const eqEditorHosted = useEqStore((s) => s.editorHosted);
  const openEqEditor = useEqStore((s) => s.setEditorOpen);

  const selectedAudio =
    audioTracks.find((t) => t.id === selectedAudioTrackId) ||
    audioTracks.find((t) => t.isDefault) ||
    audioTracks[0] ||
    null;
  const selectedCaption = captions.find((c) => c.id === selectedCaptionId) || null;
  const primaryCaptions = captions.filter((c) => !c.isTranslation);
  const translatedCaptions = captions.filter((c) => c.isTranslation);

  const openNoteAtCurrentTime = () => {
    if (!currentVideo) return;
    closeSheet();
    useNotesStore.getState().openEditor({
      kind: "Video",
      targetId: currentVideo.id,
      subject: {
        title: currentVideo.title,
        channelName: currentVideo.channelName || "",
        channelId: currentVideo.channelId || "",
        thumbnailUrl: currentVideo.thumbnailUrl || "",
        durationSeconds: currentVideo.durationSeconds ?? 0,
        channelAvatarUrl: currentVideo.channelAvatarUrl || "",
      },
      insertAtSeconds: currentVideo.isLive ? undefined : currentTime,
    });
  };

  const toggleStatsForNerds = () => {
    closeSheet();
    window.dispatchEvent(new Event(FLOW_TOGGLE_STATS_EVENT));
  };

  const effectivePane: SettingsPane = isSleepOnly ? "sleep" : pane;
  const isSubPane = !isPlayOn && effectivePane !== "root" && !isSleepOnly;
  const headerTitle = isPlayOn
    ? getString("play_on_title")
    : isSleepOnly
      ? getString("sleep_timer")
      : effectivePane === "root"
        ? getString("player_menu_settings")
        : getString(SUBPANE_TITLE[effectivePane]);

  const goBackPane = () => {
    if (effectivePane === "captions-translate" || effectivePane === "captions-customize") {
      setPane("captions");
    } else {
      setPane("root");
    }
  };

  return (
    <MobileWatchSheet
      name="mobile-player-settings"
      open={open}
      title={headerTitle}
      onClose={closeSheet}
      onBack={isSubPane ? goBackPane : null}
    >
      {isPlayOn && (
        <div className="[&>div]:w-full [&>div]:max-h-none [&>div]:border-0 [&>div]:bg-surface-container-high">
          <PlayOnPopover onClose={closeSheet} />
        </div>
      )}

      {!isPlayOn && effectivePane === "root" && (
        <div className="flex flex-col gap-4">
          {/* Video */}
          <Section title={getString("download_mode_video")}>
            {downloadedRecord && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDownloadedPlaybackMode(downloadedPlaybackMode === "offline" ? "stream" : "offline")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setDownloadedPlaybackMode(downloadedPlaybackMode === "offline" ? "stream" : "offline");
                  }
                }}
                className="flex w-full items-start justify-between gap-3 px-4 py-3 text-start active:bg-surface-container-highest"
              >
                <span className="flex min-w-0 items-start gap-3.5">
                  <span className="mt-0.5 shrink-0 text-primary">
                    {playingOffline ? <HardDrive className="h-[19px] w-[19px]" /> : <Wifi className="h-[19px] w-[19px]" />}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-chrome-neutral-100">
                      <span>{getString("ios_player_source_title")}</span>
                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">
                        {getString(playingOffline ? "ios_downloaded_playback_offline" : "ios_downloaded_playback_stream")}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-chrome-neutral-400">
                      {getString(sourceDescriptionKey)}
                    </span>
                  </span>
                </span>
                <div className="mt-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <ToggleSwitch
                    checked={downloadedPlaybackMode === "offline"}
                    onChange={(preferOffline) => setDownloadedPlaybackMode(preferOffline ? "offline" : "stream")}
                  />
                </div>
              </div>
            )}
            <NavRow
              icon={<Monitor className="h-[19px] w-[19px]" />}
              label={getString("player_menu_quality")}
              value={selectedVariant ? codecQualityLabel(selectedVariant) : autoQualityLabel(shownQuality)}
              onClick={() => setPane("quality")}
            />
            {resize && (
              <NavRow
                icon={<Scaling className="h-[19px] w-[19px]" />}
                label={getString("player_menu_resize")}
                value={getString(VIDEO_FIT_LABELS[videoFit])}
                onClick={() => setPane("resize")}
              />
            )}
            {nativePipPlatform() && (
              <NavRow
                icon={<PictureInPicture2 className="h-[19px] w-[19px]" />}
                label={getString("player_picture_in_picture")}
                onClick={() => {
                  const video = playerVideo();
                  closeSheet();
                  if (video && !toggleNativePip(video).ok) {
                    useUiStore.getState().showToast({ variant: "error", message: getString("ios_pip_failed") });
                  }
                }}
              />
            )}
          </Section>

          {/* Playback */}
          <Section title={getString("settings_group_playback")}>
            <NavRow
              icon={<Gauge className="h-[19px] w-[19px]" />}
              label={getString("player_menu_speed")}
              value={speedLabel(playbackRate)}
              onClick={() => setPane("speed")}
            />
            {loop && (
              <ToggleRow
                icon={<Repeat1 className="h-[19px] w-[19px]" />}
                label={getString("player_settings_loop")}
                checked={loop.on}
                onChange={loop.onToggle}
              />
            )}
            <ToggleRow
              icon={<SkipForward className="h-[19px] w-[19px]" />}
              label={getString("settings_autoplay")}
              checked={autoplayEnabled}
              onChange={setAutoplayEnabled}
            />
            <ToggleRow
              icon={<Shield className="h-[19px] w-[19px]" />}
              label="SponsorBlock"
              subtitle={
                sponsorBlockSegments.length > 0
                  ? `${sponsorBlockSegments.length} segments in this video`
                  : undefined
              }
              checked={sponsorBlockEnabled}
              onChange={(next) => void setSponsorBlockEnabled(next)}
            />
            <NavRow
              icon={<Moon className="h-[19px] w-[19px]" />}
              label={getString("sleep_timer")}
              value={<SleepTimerLabel />}
              onClick={() => setPane("sleep")}
            />
          </Section>

          {/* Note */}
          {currentVideo && (
            <Section title={getString("note_title")}>
              <NavRow
                icon={<StickyNote className="h-[19px] w-[19px]" />}
                label={
                  currentVideo.isLive
                    ? getString("note_add")
                    : `${getString("note_title")} · ${formatTime(currentTime)}`
                }
                onClick={openNoteAtCurrentTime}
              />
            </Section>
          )}

          {/* Audio Settings */}
          <Section title={getString("settings_group_audio")}>
            {audioTracks.length > 0 && (
              <NavRow
                icon={<AudioLines className="h-[19px] w-[19px]" />}
                label={getString("player_menu_audio")}
                value={selectedAudio?.label ?? getString("player_menu_audio_original")}
                onClick={() => setPane("audio")}
              />
            )}
            {eqAvailable && eqEditorHosted && (
              <NavRow
                icon={<SlidersHorizontal className="h-[19px] w-[19px]" />}
                label={getString("music_equalizer")}
                value={getString(eqActive ? "eq_state_on" : "eq_state_off")}
                onClick={() => {
                  closeSheet();
                  openEqEditor(true);
                }}
              />
            )}
            <ToggleRow
              icon={<FastForward className="h-[19px] w-[19px]" />}
              label={getString("ios_skip_silence")}
              checked={skipSilence}
              onChange={toggleSkipSilence}
            />
            <ToggleRow
              icon={<Volume2 className="h-[19px] w-[19px]" />}
              label={getString("settings_stable_volume")}
              checked={stableVolume}
              onChange={setStableVolume}
            />
          </Section>

          {/* Captions */}
          <Section title={getString("player_menu_subtitles")}>
            <NavRow
              icon={<Captions className="h-[19px] w-[19px]" />}
              label={getString("player_menu_subtitles")}
              value={selectedCaption ? selectedCaption.label : getString("player_menu_subtitles_off")}
              onClick={() => setPane("captions")}
            />
          </Section>

          {/* Display */}
          <Section title={getString("settings_display")}>
            <ToggleRow
              icon={<AmbientModeIcon className="h-[19px] w-[19px]" />}
              label={getString("settings_ambient_mode")}
              subtitle={getString("settings_ambient_mode_desc")}
              checked={ambientMode}
              onChange={setAmbientMode}
            />
            <ToggleRow
              icon={<SunDim className="h-[19px] w-[19px]" />}
              label={getString("settings_ambient_glow")}
              subtitle={getString("settings_ambient_glow_desc")}
              checked={ambientGlow}
              onChange={setAmbientGlow}
            />
            {spherical && (
              <>
                <ToggleRow
                  icon={<Move3d className="h-[19px] w-[19px]" />}
                  label={getString("player_settings_spherical_view")}
                  checked={spherical.shown}
                  onChange={() => spherical.onToggle(!spherical.shown)}
                />
                {spherical.shown && (
                  <NavRow
                    icon={<Rotate3d className="h-[19px] w-[19px]" />}
                    label={getString("player_settings_spherical_drag_speed")}
                    value={`${lookSpeed}x`}
                    onClick={() => setPane("look-speed")}
                  />
                )}
              </>
            )}
            <NavRow
              icon={<Activity className="h-[19px] w-[19px]" />}
              label={getString("player_menu_stats")}
              onClick={toggleStatsForNerds}
            />
          </Section>
        </div>
      )}

      {!isPlayOn && effectivePane === "quality" && (
        <MobileQualityPane
          offered={offeredQualities}
          selectedQualityId={selectedQualityId}
          shownQuality={shownQuality}
          audioBytes={selectedAudio?.contentLength ?? 0}
          onSelect={(variant) => {
            onSelectQuality?.(variant);
            closeSheet();
          }}
        />
      )}

      {!isPlayOn && effectivePane === "speed" && (
        <div className="flex flex-col gap-3">
          {speedSliderEnabled && (
            <div className="rounded-2xl bg-surface-container-high p-4">
              <div className="mb-2 flex items-center justify-between text-sm font-medium text-chrome-neutral-100">
                <span>{getString("player_menu_speed")}</span>
                <span className="font-mono text-primary">{speedLabel(playbackRate)}</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={playbackRate}
                onChange={(e) => onSelectPlaybackRate(Number(e.target.value) as PlaybackRate)}
                className="w-full accent-[var(--color-primary)]"
              />
            </div>
          )}
          <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
            {speedOptions.map((rate) => (
              <CheckRow
                key={rate}
                label={speedLabel(rate)}
                selected={Math.abs(playbackRate - rate) < 0.01}
                onClick={() => {
                  onSelectPlaybackRate(rate);
                  closeSheet();
                }}
              />
            ))}
          </div>
        </div>
      )}

      {!isPlayOn && effectivePane === "audio" && (
        <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
          {audioTracks.map((track) => (
            <CheckRow
              key={track.id}
              label={track.label}
              subtitle={track.isDefault ? getString("player_menu_audio_original") : undefined}
              selected={selectedAudio?.id === track.id}
              onClick={() => {
                setSelectedAudioTrackId(track.id);
                closeSheet();
              }}
            />
          ))}
        </div>
      )}

      {!isPlayOn && effectivePane === "captions" && (
        <div className="flex flex-col gap-3">
          <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
            <CheckRow
              label={getString("player_menu_subtitles_off")}
              selected={selectedCaptionId === "off"}
              onClick={() => {
                setSelectedCaptionId("off");
                closeSheet();
              }}
            />
            {primaryCaptions.map((caption) => (
              <div key={caption.id} className="flex items-center">
                <div className="min-w-0 flex-1">
                  <CheckRow
                    label={caption.label}
                    selected={selectedCaptionId === caption.id}
                    onClick={() => {
                      setSelectedCaptionId(caption.id);
                      closeSheet();
                    }}
                  />
                </div>
                {isLocalCaption(caption) && localCaptionPath(caption) && (
                  <div className="pe-2">
                    <RemoveSubtitleFileButton path={localCaptionPath(caption)!} />
                  </div>
                )}
              </div>
            ))}
            {translatedCaptions.length > 0 && (
              <NavRow
                icon={<Captions className="h-[19px] w-[19px]" />}
                label={getString("player_captions_auto_translate")}
                onClick={() => setPane("captions-translate")}
              />
            )}
          </div>

          <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60 p-1">
            <NavRow
              icon={<Sliders className="h-[19px] w-[19px]" />}
              label={getString("player_menu_subtitle_style")}
              onClick={() => setPane("captions-customize")}
            />
            <AddSubtitleFileRow rowClass="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-3 text-start text-[15px] font-medium text-chrome-neutral-100 active:bg-surface-container-highest" />
            {selectedCaptionId !== "off" && <SubtitleTimingRow />}
          </div>
        </div>
      )}

      {!isPlayOn && effectivePane === "captions-translate" && (
        <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
          {translatedCaptions.map((caption) => (
            <CheckRow
              key={caption.id}
              label={caption.label}
              selected={selectedCaptionId === caption.id}
              onClick={() => {
                setSelectedCaptionId(caption.id);
                closeSheet();
              }}
            />
          ))}
        </div>
      )}

      {!isPlayOn && effectivePane === "captions-customize" && (
        <div className="rounded-2xl bg-surface-container-high p-3">
          <SubtitleCustomizer />
        </div>
      )}

      {!isPlayOn && effectivePane === "resize" && resize && (
        <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
          {VIDEO_FITS.map((fit) => (
            <CheckRow
              key={fit}
              label={getString(VIDEO_FIT_LABELS[fit])}
              selected={videoFit === fit}
              onClick={() => {
                setVideoFit(fit);
                closeSheet();
              }}
            />
          ))}
          {resize.onZoomIn && (
            <NavRow
              icon={<ZoomIn className="h-[19px] w-[19px]" />}
              label={getString("player_menu_zoom_in")}
              onClick={() => {
                resize.onZoomIn?.();
                closeSheet();
              }}
            />
          )}
        </div>
      )}

      {!isPlayOn && effectivePane === "look-speed" && (
        <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
          {LOOK_SPEEDS.map((speed) => (
            <CheckRow
              key={speed}
              label={`${speed}x`}
              selected={lookSpeed === speed}
              onClick={() => {
                setLookSpeed(speed);
                closeSheet();
              }}
            />
          ))}
        </div>
      )}

      {!isPlayOn && effectivePane === "sleep" && (
        <div className="rounded-2xl bg-surface-container-high p-2">
          <SleepTimerPanel tone="video" onDone={closeSheet} />
        </div>
      )}
    </MobileWatchSheet>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="px-1 text-xs font-semibold tracking-wide text-primary">{title}</div>
      <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/60">
        {children}
      </div>
    </div>
  );
}

function NavRow({
  icon,
  label,
  value,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-3 text-start active:bg-surface-container-highest"
    >
      <span className="flex min-w-0 items-center gap-3.5 text-[15px] font-medium text-chrome-neutral-100">
        <span className="shrink-0 text-chrome-neutral-300">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-sm text-chrome-neutral-400">
        {value ? <span className="max-w-[140px] truncate">{value}</span> : null}
        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
      </span>
    </button>
  );
}

function ToggleRow({
  icon,
  label,
  subtitle,
  checked,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  subtitle?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onChange(!checked)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onChange(!checked);
        }
      }}
      className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-3 text-start active:bg-surface-container-highest"
    >
      <span className="flex min-w-0 items-center gap-3.5">
        <span className="shrink-0 text-chrome-neutral-300">{icon}</span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium text-chrome-neutral-100">{label}</span>
          {subtitle ? <span className="block truncate text-xs text-chrome-neutral-400">{subtitle}</span> : null}
        </span>
      </span>
      <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
        <ToggleSwitch checked={checked} onChange={onChange} />
      </div>
    </div>
  );
}
