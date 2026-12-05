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
import { markShowWatched, rateTitleProgress, trackTitle, undoBulkMark, type TrackChange } from "../lib/api/titleTracker";
import { getPlural, getString } from "../lib/i18n/index";
import { applyTrackChange, untrackedEntry, type TrackableTitle } from "../lib/titles/tracker";
import { useUiStore } from "./useUiStore";
import { hidesFiller } from "../lib/titles/filler";

interface TitlesState {
  library: LibraryEntry[];
  libraryLoaded: boolean;
  /** Watched rows per title (`titleKey`): a movie, or every episode of a show. */
  progress: Record<string, TitleProgress[]>;
  loadLibrary: () => Promise<void>;
  /** Adds to the watchlist (Plan to watch) or takes out of the tracker at once; goes back if the save fails. */
  toggleSaved: (title: TitleSummary) => Promise<void>;
  /** Changes a title's status, rating, notes or reminder at once, adding it when untracked; goes back if the save fails. */
  track: (title: TrackableTitle, change: TrackChange) => Promise<void>;
  /** Marks every aired episode up to one, or the whole show when `upTo` is null, with an Undo. */
  markShow: (tmdb: number, upTo: { season: number; episode: number } | null) => Promise<void>;
  /** Rates one movie or episode at once; goes back if the save fails. */
  rateProgress: (kind: TitleKind, tmdb: number, mediaId: string, rating: number | null) => Promise<void>;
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

function replaceEntry(library: LibraryEntry[], entry: LibraryEntry): LibraryEntry[] {
  return library.some((other) => other.id === entry.id) ? library.map((other) => (other.id === entry.id ? entry : other)) : [entry, ...library];
}

export const useTitlesStore = create<TitlesState>((set, get) => ({
  library: [],
  libraryLoaded: false,
  progress: {},
  continueItems: null,
  loadContinue: async () => {
    try {
      set({ continueItems: await getContinueWatching(hidesFiller()) });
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
    const entry = untrackedEntry(title, Date.now());
    set({ library: saved ? previous.filter((other) => other.id !== title.id) : [entry, ...previous] });
    try {
      await setTitleSaved(entry, !saved);
    } catch (error) {
      set({ library: previous });
      failed(error, "Failed to save the watchlist");
    }
  },
  track: async (title, change) => {
    const previous = get().library;
    const current = previous.find((entry) => entry.id === title.id) ?? null;
    set({ library: replaceEntry(previous, applyTrackChange(current, title, change, Date.now())) });
    try {
      const stored = await trackTitle(current ?? untrackedEntry(title, Date.now()), change);
      set({ library: replaceEntry(get().library, stored) });
    } catch (error) {
      set({ library: previous });
      failed(error, "Failed to save the title's tracking");
    }
  },
  markShow: async (tmdb, upTo) => {
    const reload = () => Promise.all([get().loadProgress("tv", tmdb), get().loadLibrary()]);
    try {
      const mark = await markShowWatched(tmdb, upTo);
      await reload();
      const toast = useUiStore.getState().showToast;
      if (mark.ids.length === 0) {
        toast({ message: getString("titles_marked_nothing") });
        return;
      }
      const undo = async () => {
        try {
          await undoBulkMark(mark);
          await reload();
        } catch (error) {
          failed(error, "Failed to undo the marks");
        }
      };
      toast({ message: getPlural("titles_marked_episodes", mark.ids.length), actions: [{ label: getString("undo"), onSelect: () => void undo() }] });
    } catch (error) {
      failed(error, "Failed to mark the episodes");
    }
  },
  rateProgress: async (kind, tmdb, mediaId, rating) => {
    const key = titleKey(kind, tmdb);
    const previous = get().progress[key] ?? [];
    const row = previous.find((other) => other.mediaId === mediaId);
    const rated: TitleProgress = row
      ? { ...row, rating }
      : { mediaId, season: null, episode: null, positionMs: 0, durationMs: 0, watched: false, updatedAt: Date.now(), rating };
    set({ progress: { ...get().progress, [key]: [...previous.filter((other) => other.mediaId !== mediaId), rated] } });
    try {
      await rateTitleProgress(mediaId, rating);
    } catch (error) {
      set({ progress: { ...get().progress, [key]: previous } });
      failed(error, "Failed to save the rating");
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
      ? ids.map((mediaId) => ({ ...(previous.find((row) => row.mediaId === mediaId) ?? { mediaId, season: null, episode: null, positionMs: 0, durationMs: 0, rating: null }), watched: true, updatedAt: now }))
      : [];
    set({ progress: { ...get().progress, [key]: [...kept, ...added] } });
    try {
      await setTitlesWatched(ids, watched);
      // Marking can move the title's status (Completed after a movie or a finished show's last episode).
      if (watched && get().libraryLoaded) void get().loadLibrary();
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
