import { create } from "zustand";

import { SETTINGS } from "../lib/settings/schema";
import { getSettingValue, setSettingValue } from "./useAppSettingsStore";

export type SleepTimerMode = "off" | "timer" | "endOfSong" | "songs";

interface SleepTimerState {
  mode: SleepTimerMode;
  /** When a countdown stops playback, in epoch milliseconds; null otherwise. */
  endsAt: number | null;
  /** Songs left to play before stopping in `songs` mode; null otherwise. */
  remainingSongs: number | null;
  /** Whether this timer quits Flow instead of pausing. */
  quitOnExpiry: boolean;

  start: (minutes: number, quit: boolean) => void;
  startEndOfSong: (quit: boolean) => void;
  startSongs: (songs: number, quit: boolean) => void;
  /** Decrements `remainingSongs` at track end; returns true when the final song just ended. */
  consumeSong: () => boolean;
  /** Changes what a running timer does when it ends. */
  setQuitOnExpiry: (quit: boolean) => void;
  cancel: () => void;
}

/** The remembered "Quit Flow when it ends" choice, which new timers start from. */
export const prefersQuitOnExpiry = (): boolean =>
  getSettingValue(SETTINGS.SLEEP_TIMER_CLOSE_APP_ON_EXPIRY) === "true";

export const setPrefersQuitOnExpiry = (quit: boolean): Promise<boolean> =>
  setSettingValue(SETTINGS.SLEEP_TIMER_CLOSE_APP_ON_EXPIRY, String(quit));

/** Whether the timer stops playback when the song now playing ends. */
export const stopsAtEndOfSong = (s: { mode: SleepTimerMode; remainingSongs: number | null }): boolean =>
  s.mode === "endOfSong" || (s.mode === "songs" && s.remainingSongs === 1);

/** One sleep timer for the music and video players alike; `useSleepTimerDriver` runs it. */
export const useSleepTimerStore = create<SleepTimerState>((set, get) => ({
  mode: "off",
  endsAt: null,
  remainingSongs: null,
  quitOnExpiry: false,

  start: (minutes, quit) => {
    if (!(minutes > 0)) return;
    set({ mode: "timer", endsAt: Date.now() + minutes * 60_000, remainingSongs: null, quitOnExpiry: quit });
  },

  startEndOfSong: (quit) => set({ mode: "endOfSong", endsAt: null, remainingSongs: null, quitOnExpiry: quit }),

  startSongs: (songs, quit) => {
    const count = Math.floor(songs);
    if (!(count >= 1)) return;
    set({ mode: "songs", endsAt: null, remainingSongs: count, quitOnExpiry: quit });
  },

  consumeSong: () => {
    const { mode, remainingSongs } = get();
    if (mode !== "songs" || remainingSongs === null) return false;
    if (remainingSongs <= 1) return true;
    set({ remainingSongs: remainingSongs - 1 });
    return false;
  },

  setQuitOnExpiry: (quit) => set((s) => (s.mode === "off" ? {} : { quitOnExpiry: quit })),

  cancel: () => set({ mode: "off", endsAt: null, remainingSongs: null, quitOnExpiry: false }),
}));
