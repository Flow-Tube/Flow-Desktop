import { create } from "zustand";

import { closeStream, openResolvedStream, reportStreamFailed, type ExternalStream, type OpenedStream, type RankedStream } from "../lib/api/mediaExt";
import type { SkipMark, TitleKind } from "../lib/api/titles";
import { usePlayerStore } from "./usePlayerStore";
import type { WatchRequest } from "./useTitleWatchStore";

/** A search's streams, best first, for falling back and for switching from the player. */
export interface TitleSources {
  resolveId: string;
  streams: RankedStream[];
  /** Torrents and files only another app opens. */
  external: ExternalStream[];
  done: boolean;
}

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
  /** The search the stream came from. */
  resolveId: string;
  streamId: number;
  /** The latest search's streams; a new search replaces them while this stream keeps playing. */
  sources: TitleSources;
  /** Streams of `sources` that already failed in this player. */
  tried: number[];
  /** The episode after this one, when there is one. */
  next: WatchRequest | null;
  /** The audio language to pick when the stream has several. */
  audioLang: string | null;
  /** The viewer's language, for subtitles when the audio is in another. */
  subtitleLang: string | null;
  /** Set when a download plays from disk: its source's name and the skip marks kept with it. */
  saved?: { source: string; skips: SkipMark[] } | null;
  /** Set when the viewer's own file plays: its name and size, for the Source pane. */
  localFile?: { fileName: string; sizeBytes: number } | null;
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
  /** Slower sources answered after playback began, or a new search did; their streams join the fallbacks. */
  setSources: (sources: TitleSources) => void;
  /** Bumped to look for sources again without leaving the player. */
  searchRound: number;
  searchAgain: () => void;
  /** Opens another of the found streams at `positionSec`. Throws when it won't open. */
  switchStream: (streamId: number, positionSec: number) => Promise<void>;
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
  searchRound: 0,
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
  setSources: (sources) => {
    const playing = get().playing;
    if (!playing) return;
    const tried = playing.sources.resolveId === sources.resolveId ? playing.tried : [];
    set({ playing: { ...playing, sources, tried } });
  },
  searchAgain: () => {
    const playing = get().playing;
    // The old list stays until the new search answers.
    set({ searchRound: get().searchRound + 1, playing: playing ? { ...playing, sources: { ...playing.sources, done: false } } : null });
  },
  switchStream: async (streamId, positionSec) => {
    const current = get().playing;
    if (!current) return;
    const resolveId = current.sources.resolveId;
    const stream = await openResolvedStream(resolveId, streamId);
    if (get().playing?.stream.token !== current.stream.token) {
      void closeStream(stream.token).catch(() => undefined);
      return;
    }
    release(current);
    const latest = get().playing ?? current;
    set({ playing: { ...latest, stream, resolveId, streamId, startAtSec: positionSec, saved: null, localFile: null } });
  },
  fallback: async (positionSec, reason) => {
    const current = get().playing;
    if (!current) return false;
    void reportStreamFailed(current.resolveId, current.streamId, reason).catch(() => undefined);
    const resolveId = current.sources.resolveId;
    const tried = resolveId === current.resolveId ? [...current.tried, current.streamId] : [...current.tried];
    for (const streamId of current.sources.streams.map((s) => s.id).filter((id) => !tried.includes(id))) {
      tried.push(streamId);
      try {
        const stream = await openResolvedStream(resolveId, streamId);
        // The user may have closed the player or picked something else meanwhile.
        if (get().playing?.stream.token !== current.stream.token) {
          void closeStream(stream.token).catch(() => undefined);
          return false;
        }
        release(current);
        const latest = get().playing ?? current;
        set({ playing: { ...latest, stream, resolveId, streamId, tried, startAtSec: positionSec }, fellBack: get().fellBack + 1 });
        return true;
      } catch {
        void reportStreamFailed(resolveId, streamId, "could not open").catch(() => undefined);
      }
    }
    return false;
  },
}));
