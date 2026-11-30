import { create } from "zustand";

import { closeStream, openResolvedStream, reportStreamFailed, type OpenedStream } from "../lib/api/mediaExt";
import type { TitleKind } from "../lib/api/titles";
import { usePlayerStore } from "./usePlayerStore";
import type { WatchRequest } from "./useTitleWatchStore";

/** What the Movies & TV player shows. It has nothing to do with the YouTube player's queue. */
export interface TitlePlayback {
  /** `title:m…` or `title:e…`. */
  mediaId: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  /** The episode line under a show's name. */
  detail: string | null;
  stream: OpenedStream;
  startAtSec: number;
  /** The search the stream came from, and its streams best first, for falling back. */
  resolveId: string;
  streamId: number;
  ranked: number[];
  /** Streams that already failed in this player. */
  tried: number[];
  /** The episode after this one, when there is one. */
  next: WatchRequest | null;
  /** The audio language to pick when the stream has several. */
  audioLang: string | null;
  /** The viewer's language, for subtitles when the audio is in another. */
  subtitleLang: string | null;
}

interface TitlePlayerState {
  playing: TitlePlayback | null;
  /** Kept across episodes and fallbacks for the session; separate from the YouTube player's. */
  volume: number;
  muted: boolean;
  speed: number;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  setSpeed: (speed: number) => void;
  /** How many streams failed before this one, for the player's notice. */
  fellBack: number;
  open: (playback: TitlePlayback) => void;
  close: () => void;
  /** Slower sources answered after playback began; their streams join the fallbacks. */
  setRanked: (resolveId: string, ranked: number[]) => void;
  /**
   * The current stream failed: tries the next ranked one from `positionSec`. False when none is
   * left or none would open.
   */
  fallback: (positionSec: number, reason: string) => Promise<boolean>;
}

/** The player saves its position and reloads the title's progress itself, after the last save. */
function release(playback: TitlePlayback | null) {
  if (!playback) return;
  void closeStream(playback.stream.token).catch(() => undefined);
}

export const useTitlePlayerStore = create<TitlePlayerState>((set, get) => ({
  playing: null,
  fellBack: 0,
  volume: 1,
  muted: false,
  speed: 1,
  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)), muted: volume <= 0 }),
  setMuted: (muted) => set({ muted }),
  setSpeed: (speed) => set({ speed }),
  open: (playback) => {
    release(get().playing);
    // Only one thing plays at a time.
    usePlayerStore.getState().setIsPlaying(false);
    set({ playing: playback, fellBack: 0 });
  },
  close: () => {
    release(get().playing);
    set({ playing: null, fellBack: 0 });
  },
  setRanked: (resolveId, ranked) => {
    const playing = get().playing;
    if (playing?.resolveId === resolveId) set({ playing: { ...playing, ranked } });
  },
  fallback: async (positionSec, reason) => {
    const current = get().playing;
    if (!current) return false;
    void reportStreamFailed(current.resolveId, current.streamId, reason).catch(() => undefined);
    const tried = [...current.tried, current.streamId];
    for (const streamId of current.ranked.filter((id) => !tried.includes(id))) {
      tried.push(streamId);
      try {
        const stream = await openResolvedStream(current.resolveId, streamId);
        // The user may have closed the player or picked something else meanwhile.
        if (get().playing?.stream.token !== current.stream.token) {
          void closeStream(stream.token).catch(() => undefined);
          return false;
        }
        release(current);
        const latest = get().playing ?? current;
        set({ playing: { ...latest, stream, streamId, tried, startAtSec: positionSec }, fellBack: get().fellBack + 1 });
        return true;
      } catch {
        void reportStreamFailed(current.resolveId, streamId, "could not open").catch(() => undefined);
      }
    }
    return false;
  },
}));
