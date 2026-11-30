import { create } from "zustand";

import {
  dismissContinueWatching,
  getContinueWatching,
  getTitleLibrary,
  getTitleProgress,
  setTitleSaved,
  setTitlesWatched,
  type ContinueItem,
  type LibraryEntry,
  type TitleKind,
  type TitleProgress,
  type TitleSummary,
} from "../lib/api/titles";
import { getString } from "../lib/i18n/index";
import { useUiStore } from "./useUiStore";

interface TitlesState {
  library: LibraryEntry[];
  libraryLoaded: boolean;
  /** Watched rows per title (`titleKey`): a movie, or every episode of a show. */
  progress: Record<string, TitleProgress[]>;
  loadLibrary: () => Promise<void>;
  /** Adds to or removes from the watchlist at once; goes back if the save fails. */
  toggleSaved: (title: TitleSummary) => Promise<void>;
  loadProgress: (kind: TitleKind, tmdb: number) => Promise<void>;
  /** Marks a movie or episodes of one show watched or not, at once; goes back if the save fails. */
  setWatched: (kind: TitleKind, tmdb: number, ids: string[], watched: boolean) => Promise<void>;
  /** The continue watching shelf; `null` until first read. */
  continueItems: ContinueItem[] | null;
  loadContinue: () => Promise<void>;
  /** Takes a title off the shelf at once; puts it back if the save fails. */
  dismissContinue: (item: ContinueItem) => Promise<void>;
}

function failed(error: unknown, what: string) {
  console.error(what, error);
  useUiStore.getState().showToast({ variant: "error", message: getString("titles_save_failed") });
}

function entryFor(title: TitleSummary): LibraryEntry {
  return {
    id: title.id,
    kind: title.kind,
    tmdb: title.tmdb,
    title: title.title,
    year: title.year,
    poster: title.poster,
    addedAt: Date.now(),
  };
}

export const useTitlesStore = create<TitlesState>((set, get) => ({
  library: [],
  libraryLoaded: false,
  progress: {},
  continueItems: null,
  loadContinue: async () => {
    try {
      set({ continueItems: await getContinueWatching() });
    } catch (error) {
      console.warn("Failed to read continue watching", error);
      set({ continueItems: get().continueItems ?? [] });
    }
  },
  dismissContinue: async (item) => {
    const previous = get().continueItems ?? [];
    set({ continueItems: previous.filter((other) => other.title.id !== item.title.id) });
    try {
      await dismissContinueWatching(item.title.kind, item.title.tmdb);
    } catch (error) {
      set({ continueItems: previous });
      failed(error, "Failed to remove from continue watching");
    }
  },
  loadLibrary: async () => {
    try {
      set({ library: await getTitleLibrary(), libraryLoaded: true });
    } catch (error) {
      console.warn("Failed to read the watchlist", error);
      set({ libraryLoaded: true });
    }
  },
  toggleSaved: async (title) => {
    const previous = get().library;
    const saved = previous.some((entry) => entry.id === title.id);
    const entry = entryFor(title);
    set({ library: saved ? previous.filter((other) => other.id !== title.id) : [entry, ...previous] });
    try {
      await setTitleSaved(entry, !saved);
    } catch (error) {
      set({ library: previous });
      failed(error, "Failed to save the watchlist");
    }
  },
  loadProgress: async (kind, tmdb) => {
    try {
      const rows = await getTitleProgress(kind, tmdb);
      set({ progress: { ...get().progress, [titleKey(kind, tmdb)]: rows } });
    } catch (error) {
      console.warn("Failed to read what was watched", error);
    }
  },
  setWatched: async (kind, tmdb, ids, watched) => {
    const key = titleKey(kind, tmdb);
    const previous = get().progress[key] ?? [];
    const changing = new Set(ids);
    const kept = previous.filter((row) => !changing.has(row.mediaId));
    const now = Date.now();
    const added: TitleProgress[] = watched
      ? ids.map((mediaId) => ({ mediaId, season: null, episode: null, positionMs: 0, durationMs: 0, watched: true, updatedAt: now }))
      : [];
    set({ progress: { ...get().progress, [key]: [...kept, ...added] } });
    try {
      await setTitlesWatched(ids, watched);
    } catch (error) {
      set({ progress: { ...get().progress, [key]: previous } });
      failed(error, "Failed to save what was watched");
    }
  },
}));

/** TMDB numbers movies and shows apart, so a title is its kind and number. */
export function titleKey(kind: TitleKind, tmdb: number): string {
  return `${kind}:${tmdb}`;
}

/** Ids marked watched for one title. */
export function watchedIds(rows: TitleProgress[] | undefined): Set<string> {
  return new Set((rows ?? []).filter((row) => row.watched).map((row) => row.mediaId));
}
