import { useState, type ReactNode } from "react";
import { Check, Music2, Power } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { SLEEP_TIMER_PRESETS, parseCustomMinutes, parseCustomSongs } from "../../lib/sleepTimer";
import { useSleepTimerStatus } from "../../lib/useSleepTimerStatus";
import { prefersQuitOnExpiry, setPrefersQuitOnExpiry, useSleepTimerStore } from "../../store/useSleepTimerStore";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SleepTimerNumberForm } from "./SleepTimerNumberForm";

/** The video player's settings menu, or the music player's menu. */
export type SleepTimerTone = "video" | "music";

const SONG_PRESETS = [1, 2, 3, 5, 8, 10] as const;

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const MORPH = "transition-[background-color,color,border-radius] duration-200 ease-out motion-reduce:transition-none";

/** Colours per surface: the video menu floats over the picture, the music menu sits on the app's surfaces. */
const SURFACE = {
  video: {
    title: "text-chrome-zinc-100",
    muted: "text-chrome-zinc-400",
    icon: "text-chrome-zinc-300",
    tile: "bg-chrome-white/10 text-chrome-zinc-100 hover:bg-chrome-white/15",
    hover: "hover:bg-chrome-white/10",
    tonal: "bg-chrome-white/10 text-chrome-zinc-100 hover:bg-chrome-white/20",
    divider: "border-chrome-white/10",
  },
  music: {
    title: "text-chrome-neutral-100",
    muted: "text-chrome-neutral-400",
    icon: "text-chrome-neutral-400",
    tile: "bg-surface-container text-chrome-neutral-200 hover:bg-surface-container-highest",
    hover: "hover:bg-surface-container-highest",
    tonal: "bg-surface-container-highest text-chrome-neutral-100 hover:bg-surface-container",
    divider: "border-outline-soft",
  },
} as const;

type Surface = (typeof SURFACE)[SleepTimerTone];

interface SleepTimerPanelProps {
  tone: SleepTimerTone;
  /** Called once a choice is made, so the menu holding the panel can close. */
  onDone: () => void;
}

/** A grid of equal tiles that round into a pill under the pointer, as the lyrics menu's button groups do. */
function TileGrid({ ui, children }: { ui: Surface; children: { key: string | number; label: string; onClick: () => void }[] }) {
  return (
    <div className="grid grid-cols-3 gap-1 px-1.5">
      {children.map((tile) => (
        <button
          key={tile.key}
          type="button"
          onClick={tile.onClick}
          className={`flex h-9 min-w-0 items-center justify-center rounded-md px-1 text-xs font-medium tabular-nums hover:rounded-full ${MORPH} ${FOCUS} ${ui.tile}`}
        >
          <span className="truncate">{tile.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Time or songs, as a segmented group whose chosen side is a filled pill. */
function ModeTabs({ ui, tab, onChange }: { ui: Surface; tab: "time" | "songs"; onChange: (tab: "time" | "songs") => void }) {
  const tabs = [
    { value: "time", label: getString("sleep_timer_by_time") },
    { value: "songs", label: getString("sleep_timer_by_songs") },
  ] as const;
  return (
    <div role="tablist" aria-label={getString("sleep_timer")} className="grid grid-cols-2 gap-1 px-1.5">
      {tabs.map(({ value, label }) => {
        const selected = tab === value;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(value)}
            className={`flex h-9 min-w-0 items-center justify-center px-2 text-xs font-medium ${MORPH} ${FOCUS} ${
              selected ? "rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)]" : `rounded-md ${ui.tile}`
            }`}
          >
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Row({ ui, icon, children, className = "" }: { ui: Surface; icon: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`flex h-10 w-full items-center gap-3 rounded-md px-2.5 text-start text-sm ${ui.title} ${className}`}>
      <span className={`grid h-4 w-4 shrink-0 place-items-center ${ui.icon}`}>{icon}</span>
      {children}
    </div>
  );
}

/** Presets, a custom time, End of song, a song count on music and Quit Flow, for the shared sleep timer. */
export function SleepTimerPanel({ tone, onDone }: SleepTimerPanelProps) {
  const status = useSleepTimerStatus();
  const activeQuit = useSleepTimerStore((s) => s.quitOnExpiry);
  const start = useSleepTimerStore((s) => s.start);
  const startEndOfSong = useSleepTimerStore((s) => s.startEndOfSong);
  const startSongs = useSleepTimerStore((s) => s.startSongs);
  const cancel = useSleepTimerStore((s) => s.cancel);
  const setQuitOnExpiry = useSleepTimerStore((s) => s.setQuitOnExpiry);
  const [quit, setQuit] = useState(() => (status.mode === "off" ? prefersQuitOnExpiry() : activeQuit));
  const [tab, setTab] = useState<"time" | "songs">(() => (tone === "music" && status.mode === "songs" ? "songs" : "time"));

  const ui = SURFACE[tone];
  const songs = tone === "music" && tab === "songs";

  const choose = (action: () => void) => {
    action();
    onDone();
  };

  const toggleQuit = (next: boolean) => {
    setQuit(next);
    void setPrefersQuitOnExpiry(next);
    setQuitOnExpiry(next);
  };

  const timeTiles = SLEEP_TIMER_PRESETS.map((minutes) => ({
    key: minutes,
    label: getString("sleep_timer_minutes", minutes),
    onClick: () => choose(() => start(minutes, quit)),
  }));
  const songTiles = SONG_PRESETS.map((count) => ({
    key: count,
    label: count === 1 ? getString("sleep_timer_songs_one") : getString("sleep_timer_songs_count", count),
    onClick: () => choose(() => startSongs(count, quit)),
  }));

  // The video menu's pane has its own title bar, so only the music menu names itself here.
  const showHeader = tone === "music" || status.mode !== "off";

  return (
    <div className="w-full min-w-0 space-y-1.5">
      {showHeader && (
        <div className="flex min-h-9 items-center gap-3 ps-2.5 pe-1">
          <div className="min-w-0 flex-1">
            {tone === "music" && <p className={`truncate font-medium ${ui.title}`}>{getString("sleep_timer")}</p>}
            {status.detail && <p className={`truncate tabular-nums ${tone === "music" ? `mt-0.5 text-xs ${ui.muted}` : `text-sm ${ui.title}`}`}>{status.detail}</p>}
          </div>
          {status.mode !== "off" && (
            <button
              type="button"
              onClick={() => choose(cancel)}
              className={`h-8 shrink-0 rounded-full px-3 text-xs font-medium transition-colors duration-200 ease-out ${FOCUS} ${ui.tonal}`}
            >
              {getString("sleep_timer_turn_off")}
            </button>
          )}
        </div>
      )}

      {tone === "music" && <ModeTabs ui={ui} tab={tab} onChange={setTab} />}

      <TileGrid ui={ui}>{songs ? songTiles : timeTiles}</TileGrid>

      {!songs && (
        <button type="button" onClick={() => choose(() => startEndOfSong(quit))} className={`block w-full rounded-md transition-colors duration-150 ease-out ${FOCUS} ${ui.hover}`}>
          <Row ui={ui} icon={<Music2 className="h-4 w-4" />}>
            <span className="min-w-0 flex-1 truncate">{getString("sleep_timer_end_of_song")}</span>
            {status.mode === "endOfSong" && <Check size={16} className="shrink-0" />}
          </Row>
        </button>
      )}

      <div className="px-1.5">
        <SleepTimerNumberForm
          key={songs ? "songs" : "time"}
          tone={tone}
          placeholder={getString(songs ? "sleep_timer_songs_placeholder" : "sleep_timer_custom")}
          invalidText={getString(songs ? "sleep_timer_songs_invalid" : "sleep_timer_custom_invalid")}
          parse={songs ? parseCustomSongs : parseCustomMinutes}
          onStart={(value) => choose(() => (songs ? startSongs(value, quit) : start(value, quit)))}
        />
      </div>

      <div role="separator" className={`mx-1.5 border-t ${ui.divider}`} />
      <Row ui={ui} icon={<Power className="h-4 w-4" />} className="pe-1.5">
        <span className="min-w-0 flex-1 truncate">{getString("sleep_timer_quit_on_end")}</span>
        <ToggleSwitch checked={quit} onChange={toggleQuit} />
      </Row>
    </div>
  );
}
