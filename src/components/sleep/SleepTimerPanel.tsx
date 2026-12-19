import { useState } from "react";
import { motion } from "framer-motion";
import { Check, Clock, Moon, Music2, Power } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { SLEEP_TIMER_PRESETS, parseCustomMinutes, parseCustomSongs } from "../../lib/sleepTimer";
import { useSleepTimerStatus } from "../../lib/useSleepTimerStatus";
import { prefersQuitOnExpiry, setPrefersQuitOnExpiry, useSleepTimerStore } from "../../store/useSleepTimerStore";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SleepTimerNumberForm } from "./SleepTimerNumberForm";

/** The video player's settings menu, or the music player's menu. */
export type SleepTimerTone = "video" | "music";

const SONG_PRESETS = [1, 2, 3, 5, 8, 10] as const;

const SURFACE = {
  video: {
    muted: "text-chrome-zinc-300",
    chip: "border border-chrome-white/10 bg-chrome-white/5 text-chrome-zinc-100 hover:bg-chrome-white/15",
    row: "flex h-10 w-full items-center justify-between gap-3 rounded-xl px-3 text-start text-sm font-medium text-chrome-zinc-100 transition-colors hover:bg-chrome-white/10",
    banner: "border border-chrome-white/15 bg-chrome-white/10 text-chrome-zinc-100",
    tabTrack: "bg-chrome-white/10",
    tabActive: "bg-chrome-white/20 text-chrome-white",
    tabIdle: "text-chrome-zinc-300 hover:text-chrome-white",
    divider: "border-chrome-white/10",
  },
  music: {
    muted: "text-chrome-neutral-400",
    chip: "border border-outline-soft bg-surface-container text-chrome-neutral-100 hover:bg-surface-container-highest",
    row: "flex h-10 w-full items-center justify-between gap-3 rounded-xl px-3 text-start text-sm font-medium text-chrome-neutral-100 transition-colors hover:bg-surface-container-highest",
    banner: "border border-[var(--color-primary)]/25 bg-[var(--color-primary)]/12 text-chrome-neutral-100",
    tabTrack: "bg-surface-container",
    tabActive: "bg-surface-container-highest text-chrome-neutral-100 shadow-sm",
    tabIdle: "text-chrome-neutral-400 hover:text-chrome-neutral-200",
    divider: "border-outline-soft/60",
  },
} as const;

interface SleepTimerPanelProps {
  tone: SleepTimerTone;
  /** Called once a choice is made, so the menu holding the panel can close. */
  onDone: () => void;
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

  const choose = (action: () => void) => {
    action();
    onDone();
  };

  const toggleQuit = (next: boolean) => {
    setQuit(next);
    void setPrefersQuitOnExpiry(next);
    setQuitOnExpiry(next);
  };

  const showSongsTab = tone === "music" && tab === "songs";

  return (
    <div className="w-full min-w-0 space-y-3">
      {status.mode !== "off" && (
        <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 ${ui.banner}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <Moon size={16} className="shrink-0 text-[var(--color-primary)]" fill="currentColor" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tabular-nums">{status.label}</p>
              {status.detail && <p className={`truncate text-xs ${ui.muted}`}>{status.detail}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => choose(cancel)}
            className="shrink-0 rounded-lg bg-chrome-white/10 px-2.5 py-1 text-xs font-medium transition-colors hover:bg-chrome-white/20"
          >
            {getString("sleep_timer_turn_off")}
          </button>
        </div>
      )}

      {tone === "music" && (
        <div className={`grid grid-cols-2 gap-1 rounded-xl p-1 ${ui.tabTrack}`} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "time"}
            onClick={() => setTab("time")}
            className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === "time" ? ui.tabActive : ui.tabIdle
            }`}
          >
            <Clock size={13} />
            <span>{getString("sleep_timer")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "songs"}
            onClick={() => setTab("songs")}
            className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === "songs" ? ui.tabActive : ui.tabIdle
            }`}
          >
            <Music2 size={13} />
            <span>{getString("sleep_timer_by_songs")}</span>
          </button>
        </div>
      )}

      {!showSongsTab ? (
        <motion.div
          key="time"
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className="space-y-2.5"
        >
          <div className="grid grid-cols-3 gap-1.5">
            {SLEEP_TIMER_PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                onClick={() => choose(() => start(minutes, quit))}
                className={`flex h-9 min-w-0 items-center justify-center whitespace-nowrap rounded-xl px-2 text-xs font-semibold tabular-nums transition-colors ${ui.chip}`}
              >
                {getString("sleep_timer_minutes", minutes)}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`${ui.row} border ${ui.divider}`}
            onClick={() => choose(() => startEndOfSong(quit))}
          >
            <span className="flex items-center gap-2">
              <Music2 size={15} className={ui.muted} />
              {getString("sleep_timer_end_of_song")}
            </span>
            {status.mode === "endOfSong" && <Check size={16} className="text-[var(--color-primary)]" />}
          </button>

          <SleepTimerNumberForm
            tone={tone}
            placeholder={getString("sleep_timer_custom")}
            invalidText={getString("sleep_timer_custom_invalid")}
            parse={parseCustomMinutes}
            onStart={(minutes) => choose(() => start(minutes, quit))}
          />
        </motion.div>
      ) : (
        <motion.div
          key="songs"
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className="space-y-2.5"
        >
          <div className="grid grid-cols-3 gap-1.5">
            {SONG_PRESETS.map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => choose(() => startSongs(count, quit))}
                className={`flex h-9 min-w-0 items-center justify-center whitespace-nowrap rounded-xl px-2 text-xs font-semibold tabular-nums transition-colors ${ui.chip}`}
              >
                {count === 1 ? getString("sleep_timer_songs_one") : getString("sleep_timer_songs_count", count)}
              </button>
            ))}
          </div>

          <SleepTimerNumberForm
            tone={tone}
            placeholder={getString("sleep_timer_songs_placeholder")}
            invalidText={getString("sleep_timer_songs_invalid")}
            parse={parseCustomSongs}
            onStart={(songs) => choose(() => startSongs(songs, quit))}
          />
        </motion.div>
      )}

      <div className={`flex items-center justify-between gap-3 border-t pt-2.5 ${ui.divider}`}>
        <span className="flex items-center gap-2 text-sm font-medium">
          <Power size={15} className={ui.muted} />
          <span>{getString("sleep_timer_quit_on_end")}</span>
        </span>
        <ToggleSwitch checked={quit} onChange={toggleQuit} />
      </div>
    </div>
  );
}
