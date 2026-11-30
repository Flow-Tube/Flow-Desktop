import { create } from "zustand";

import {
  getTitleLibrary,
  getTitleProgress,
  setTitleSaved,
  setTitlesWatched,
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
