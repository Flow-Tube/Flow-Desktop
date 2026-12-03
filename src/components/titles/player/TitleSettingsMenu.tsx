import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AudioLines, Captions, Check, ChevronLeft, ChevronRight, Gauge, Monitor, Server, SlidersHorizontal } from "lucide-react";

import type { SubtitleChoice } from "../../../lib/api/mediaExt";
import { SubtitleCustomizer } from "../../player/SubtitleCustomizer";
import { AddSubtitleFileRow, RemoveSubtitleFileButton } from "../../player/SubtitleFilesRows";
import type { LocalSubtitleFile } from "../../../store/useLocalSubtitleStore";
import { AmbientModeIcon } from "../../ui/AmbientModeIcon";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { interfaceDir } from "../../../lib/direction";
import { PLAYER_MENU_ATTR, PLAYER_MENU_OWNER_ATTR } from "../../../lib/playerMenuDismiss";
import { useTitleSpeeds } from "../../../lib/titles/titleSpeeds";
import { languageLabel } from "../../../lib/titles/searchFilters";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { MOTION_EASE, motionMs } from "../../../lib/motion";
import type { QualityList, QualityOption, TitleTracks, TrackOption } from "../../../lib/titles/useTitlePlayback";

export type TitleSettingsPane = "root" | "quality" | "audio" | "subtitles" | "subtitle-options" | "speed" | "source";

const PANE_TITLE: Record<Exclude<TitleSettingsPane, "root">, StringKey> = {
  quality: "player_menu_quality",
  audio: "player_menu_audio",
  subtitles: "player_menu_subtitles",
  "subtitle-options": "titles_subtitle_options",
  speed: "player_menu_speed",
  source: "titles_player_source",
};
const OFFSET_STEPS = [-0.5, -0.1, 0.1, 0.5];
const PANE_SLIDE_PX = 16;
// The YouTube player's menu rows and lists.
const ROW = "flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-sm font-medium transition-colors duration-200 ease-out";
const LIST = "space-y-0.5 max-h-60 overflow-y-auto pe-1 select-scrollbar-hidden";

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function qualityName(option: QualityOption | undefined): string {
  if (!option) return "";
  if (option.height) return getString("titles_quality_height", option.height);
  return option.bitrate ? getString("titles_quality_kbps", Math.round(option.bitrate / 1000)) : "";
}

/** "Auto (720p)", "1080p" or "Auto" for what the quality button and row show. */
export function qualityValue(qualities: QualityList): string {
  if (qualities.selected !== "auto") return qualityName(qualities.options.find((o) => o.id === qualities.selected));
  const playing = qualityName(qualities.options.find((o) => o.id === qualities.playing));
  return playing ? getString("player_menu_quality_auto_with", playing) : getString("player_menu_quality_auto");
}

/** Subtitle files the viewer adds, kept under this movie or episode; `missing` ones moved or deleted. */
export interface SubtitleFiles {
  for: string;
  missing: LocalSubtitleFile[];
}

export function trackName(option: TrackOption, index: number, fallback: StringKey): string {
  const name = option.label || option.lang || getString(fallback, index + 1);
  return option.forced ? getString("titles_player_forced", name) : name;
}

function speedName(speed: number): string {
  return speed === 1 ? getString("player_menu_speed_normal") : `${speed}x`;
}

interface TitleSettingsMenuProps {
  open: boolean;
  pane: TitleSettingsPane;
  onPaneChange: (pane: TitleSettingsPane) => void;
  onClose: () => void;
  qualities: QualityList;
  onQuality: (id: string) => void;
  tracks: TitleTracks;
  onAudio: (id: string) => void;
  onSubtitle: (id: string | null) => void;
  /** OpenSubtitles files by language, fetched when picked. */
  external: Array<{ lang: string; files: SubtitleChoice[] }>;
  onExternal: (choice: SubtitleChoice) => void;
  subtitleFiles: SubtitleFiles;
  speed: number;
  onSpeed: (speed: number) => void;
  /** The YouTube player's ambient switch, shared. */
  ambient: boolean;
  onAmbient: (on: boolean) => void;
  /** Seconds the subtitles are moved, for this movie or episode. */
  subtitleOffset: number;
  onSubtitleOffset: (seconds: number) => void;
  /** The stream playing and the pane that lists the others. */
  source: { label: string; pane: ReactNode } | null;
}

/** The Movies & TV settings menu, laid out like the YouTube player's: rows open panes that slide in. */
export function TitleSettingsMenu({
  open,
  pane,
  onPaneChange,
  onClose,
  qualities,
  onQuality,
  tracks,
  onAudio,
  onSubtitle,
  external,
  onExternal,
  subtitleFiles,
  speed,
  onSpeed,
  ambient,
  onAmbient,
  subtitleOffset,
  onSubtitleOffset,
  source,
}: TitleSettingsMenuProps) {
  const speeds = useTitleSpeeds();
  const panesRef = useRef<HTMLDivElement>(null);
  const shownPane = useRef(pane);
  const settledHeight = useRef<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = panesRef.current;
    const previous = shownPane.current;
    shownPane.current = pane;
    if (!box || previous === pane) return;
    const from = settledHeight.current;
    const to = box.offsetHeight;
    settledHeight.current = to;
    const duration = motionMs("--motion-pane");
    if (!open || from === null || duration <= 0 || typeof box.animate !== "function") return;
    const direction = pane === "root" ? -1 : 1;
    box.animate(
      [
        { height: `${from}px`, opacity: 0, transform: `translateX(${direction * PANE_SLIDE_PX}px)` },
        { height: `${to}px`, opacity: 1, transform: "none" },
      ],
      { duration, easing: MOTION_EASE },
    );
  }, [pane, open]);

  useEffect(() => {
    if (panesRef.current) settledHeight.current = panesRef.current.offsetHeight;
  });

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!root.current?.contains(target) && !target?.closest(`[${PLAYER_MENU_OWNER_ATTR}]`)) onClose();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open, onClose]);

  const pick = (apply: () => void) => {
    apply();
    onPaneChange("root");
  };
  const check = (on: boolean) => (on ? <Check size={17} className="shrink-0 text-chrome-white" /> : null);
  const settingRow = (label: string, value: string, icon: ReactNode, to: TitleSettingsPane) => (
    <button type="button" onClick={() => onPaneChange(to)} className={cx(ROW, "h-10 py-0 text-chrome-zinc-100 hover:bg-chrome-white/10")}>
      <span className="grid h-6 w-6 shrink-0 place-items-center text-chrome-zinc-300">{icon}</span>
      <span className="min-w-0 flex-1">{label}</span>
      <bdi className="max-w-[46%] truncate text-end font-normal text-chrome-zinc-400">{value}</bdi>
      <ChevronRight size={16} className="shrink-0 text-chrome-zinc-500 rtl:-scale-x-100" />
    </button>
  );
  const audioNow = tracks.audio.findIndex((t) => t.id === tracks.audioId);
  const subtitleNow = tracks.subtitles.findIndex((t) => t.id === tracks.subtitleId);

  return (
    <div
      ref={root}
      {...{ [PLAYER_MENU_ATTR]: "" }}
      role="menu"
      aria-label={getString("player_menu_settings")}
      dir={interfaceDir()}
      className={cx(
        "absolute bottom-20 right-3 z-40 flex max-h-[calc(100%-6rem)] w-[min(92vw,320px)] origin-bottom-right flex-col overflow-hidden rounded-xl border border-chrome-white/10 bg-chrome-popover/95 p-1.5 text-chrome-white transition-[opacity,transform,visibility] sm:right-5",
        open
          ? "visible scale-100 opacity-100 duration-[var(--motion-menu-in)] ease-[var(--motion-ease)]"
          : "invisible pointer-events-none scale-[0.98] opacity-0 duration-[var(--motion-menu-out)] ease-[var(--motion-ease-exit)]",
      )}
    >
      <div ref={panesRef} className="min-h-0 overflow-y-auto select-scrollbar-hidden">
        {pane !== "root" && (
          <button
            type="button"
            onClick={() => onPaneChange("root")}
            className="mb-0.5 flex h-10 w-full min-w-0 items-center gap-2 rounded-lg ps-1.5 pe-3 text-start text-sm font-semibold transition-colors duration-200 ease-out hover:bg-chrome-white/10"
          >
            <ChevronLeft className="rtl:-scale-x-100" size={18} />
            {getString(PANE_TITLE[pane])}
          </button>
        )}

        {pane === "root" && (
          <div className="space-y-0.5">
            {settingRow(getString("player_menu_speed"), speedName(speed), <Gauge size={18} />, "speed")}
            {qualities.options.length > 1 && settingRow(getString("player_menu_quality"), qualityValue(qualities), <Monitor size={18} />, "quality")}
            {settingRow(
              getString("player_menu_subtitles"),
              subtitleNow >= 0 ? trackName(tracks.subtitles[subtitleNow]!, subtitleNow, "titles_player_subtitle_number") : getString("player_menu_subtitles_off"),
              <Captions size={18} />,
              "subtitles",
            )}
            {tracks.audio.length > 1 &&
              settingRow(
                getString("player_menu_audio"),
                audioNow >= 0 ? trackName(tracks.audio[audioNow]!, audioNow, "titles_player_audio_number") : "",
                <AudioLines size={18} />,
                "audio",
              )}
            {source && settingRow(getString("titles_player_source"), source.label, <Server size={18} />, "source")}
            <div className={cx(ROW, "text-chrome-zinc-100")}>
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center text-chrome-zinc-300"><AmbientModeIcon size={18} /></span>
                <span className="min-w-0 flex-1">{getString("settings_ambient_mode")}</span>
              </span>
              <ToggleSwitch checked={ambient} onChange={onAmbient} />
            </div>
          </div>
        )}

        {pane === "speed" && (
          <div className={LIST}>
            {speeds.slider && (
              <div className="rounded-lg px-3 py-3 text-sm text-chrome-zinc-100">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-chrome-zinc-300">
                  <span>{getString("player_menu_speed_label")}</span>
                  <span className="font-mono text-primary">{speed}x</span>
                </div>
                <input
                  aria-label={getString("player_menu_speed")}
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.05}
                  value={speed}
                  onChange={(event) => onSpeed(Number(event.target.value))}
                  className="h-1 w-full accent-primary"
                />
              </div>
            )}
            {speeds.options.map((value) => (
              <button key={value} type="button" onClick={() => pick(() => onSpeed(value))} className={cx(ROW, "hover:bg-chrome-white/10")}>
                <span>{speedName(value)}</span>
                {check(speed === value)}
              </button>
            ))}
          </div>
        )}

        {pane === "quality" && (
          <div className={LIST}>
            <button type="button" onClick={() => pick(() => onQuality("auto"))} className={cx(ROW, "text-chrome-zinc-100 hover:bg-chrome-white/10")}>
              <span className="flex items-center gap-1.5">
                <span>{getString("player_menu_quality_auto")}</span>
                {qualities.selected === "auto" && qualities.playing ? (
                  <span className="text-xs font-normal text-chrome-zinc-400">({qualityName(qualities.options.find((o) => o.id === qualities.playing))})</span>
                ) : null}
              </span>
              {check(qualities.selected === "auto")}
            </button>
            {qualities.options.map((option) => (
              <button key={option.id} type="button" onClick={() => pick(() => onQuality(option.id))} className={cx(ROW, "text-chrome-zinc-100 hover:bg-chrome-white/10")}>
                <span className="flex flex-col text-start leading-tight">
                  <span>{qualityName(option)}</span>
                  {option.height && option.bitrate ? (
                    <span className="text-xs font-normal text-chrome-zinc-400">{getString("titles_quality_kbps", Math.round(option.bitrate / 1000))}</span>
                  ) : null}
                </span>
                {check(qualities.selected === option.id)}
              </button>
            ))}
          </div>
        )}

        {pane === "source" && source ? source.pane : null}

        {pane === "subtitle-options" && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2 rounded-lg px-3 py-2">
              <div className="flex items-center justify-between text-sm font-medium">
                <span>{getString("titles_subtitle_timing")}</span>
                <span className="font-mono tabular-nums text-chrome-zinc-300">{`${subtitleOffset > 0 ? "+" : ""}${subtitleOffset.toFixed(1)} s`}</span>
              </div>
              <div className="flex gap-1.5">
                {OFFSET_STEPS.map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => onSubtitleOffset(Math.round((subtitleOffset + step) * 10) / 10)}
                    className="flex-1 rounded-md bg-chrome-white/10 py-1 text-xs font-semibold tabular-nums transition-colors duration-200 ease-out hover:bg-chrome-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {step > 0 ? `+${step}` : step}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onSubtitleOffset(0)}
                  disabled={subtitleOffset === 0}
                  className="rounded-md px-2 py-1 text-xs font-semibold text-chrome-zinc-300 transition-colors duration-200 ease-out hover:bg-chrome-white/10 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {getString("titles_subtitle_timing_reset")}
                </button>
              </div>
              <p className="text-xs text-chrome-zinc-400">{getString("titles_subtitle_timing_hint")}</p>
            </div>
            <div className="max-h-56 overflow-y-auto pe-1 select-scrollbar-hidden">
              <SubtitleCustomizer />
            </div>
          </div>
        )}

        {pane === "subtitles" && (
          <div className={LIST}>
            <button type="button" onClick={() => onPaneChange("subtitle-options")} className={cx(ROW, "hover:bg-chrome-white/10")}>
              <span className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-chrome-zinc-300" />
                {getString("titles_subtitle_options")}
              </span>
              <ChevronRight size={16} className="shrink-0 text-chrome-zinc-500 rtl:-scale-x-100" />
            </button>
            <button type="button" onClick={() => pick(() => onSubtitle(null))} className={cx(ROW, "hover:bg-chrome-white/10")}>
              <span>{getString("player_menu_subtitles_off")}</span>
              {check(tracks.subtitleId === null)}
            </button>
            <AddSubtitleFileRow rowClass={cx(ROW, "hover:bg-chrome-white/10")} videoId={subtitleFiles.for} />
            {tracks.subtitles.map((option, index) =>
              option.file ? (
                <div key={option.id} className="flex items-center gap-1 rounded-lg pe-2 transition-colors duration-200 ease-out hover:bg-chrome-white/10">
                  <button type="button" onClick={() => pick(() => onSubtitle(option.id))} className={cx(ROW, "min-w-0 flex-1")}>
                    <bdi className="min-w-0 truncate">{option.label}</bdi>
                    {check(tracks.subtitleId === option.id)}
                  </button>
                  <RemoveSubtitleFileButton path={option.file} videoId={subtitleFiles.for} />
                </div>
              ) : (
                <button key={option.id} type="button" onClick={() => pick(() => onSubtitle(option.id))} className={cx(ROW, "hover:bg-chrome-white/10")}>
                  <bdi className="min-w-0 truncate">{trackName(option, index, "titles_player_subtitle_number")}</bdi>
                  {check(tracks.subtitleId === option.id)}
                </button>
              ),
            )}
            {subtitleFiles.missing.map((file) => (
              <div key={file.path} className="flex items-center gap-1 pe-2">
                <span className={cx(ROW, "min-w-0 flex-1 text-chrome-zinc-500")}>
                  <bdi className="min-w-0 truncate">{getString("titles_subtitle_file_missing", file.name)}</bdi>
                </span>
                <RemoveSubtitleFileButton path={file.path} videoId={subtitleFiles.for} />
              </div>
            ))}
            {external.length > 0 ? (
              <p className="px-3 pb-1 pt-2 text-xs font-semibold text-chrome-zinc-400">{getString("titles_player_opensubtitles")}</p>
            ) : null}
            {external.flatMap((group) =>
              group.files.map((file, index) => (
                <button key={file.id} type="button" onClick={() => pick(() => onExternal(file))} className={cx(ROW, "hover:bg-chrome-white/10")}>
                  <bdi className="min-w-0 truncate">{group.files.length > 1 ? `${languageLabel(group.lang)} ${index + 1}` : languageLabel(group.lang)}</bdi>
                </button>
              )),
            )}
          </div>
        )}

        {pane === "audio" && (
          <div className={LIST}>
            {tracks.audio.map((option, index) => (
              <button key={option.id} type="button" onClick={() => pick(() => onAudio(option.id))} className={cx(ROW, "hover:bg-chrome-white/10")}>
                <span>
                  <bdi>{trackName(option, index, "titles_player_audio_number")}</bdi>
                  {option.lang && option.label ? <span className="ms-1 text-xs font-normal text-chrome-zinc-400">{option.lang}</span> : null}
                </span>
                {check(tracks.audioId === option.id)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
