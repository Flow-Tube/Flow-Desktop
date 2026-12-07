import { create } from "zustand";

import {
  cancelTitleDownload,
  deleteSavedTitles,
  listSavedTitles,
  pauseTitleDownload,
  resumeTitleDownload,
  startTitleDownload,
  type SavedTitle,
  type TitleDownloadProgress,
  type TitleDownloadRequest,
} from "../lib/api/titleDownloads";

/** Downloads that are still running, waiting, paused or failed. */
const UNFINISHED = new Set(["queued", "searching", "downloading", "finishing", "paused", "failed"]);

interface TitleDownloadsState {
  /** Finished downloads, newest first. */
  saved: SavedTitle[];
  loaded: boolean;
  /** Unfinished downloads by job id. */
  jobs: Record<string, TitleDownloadProgress>;
  /** Downloads that finished while the app was open, by job id, kept for the dock until dismissed. */
  finished: Record<string, TitleDownloadProgress>;
  /** Takes finished downloads off the dock. */
  dismiss: (ids: string[]) => void;
  load: () => Promise<void>;
  /** Loads the saved list once; later calls wait for that load. */
  ensureLoaded: () => Promise<void>;
  /** A progress event from the backend. */
  update: (progress: TitleDownloadProgress) => void;
  start: (request: TitleDownloadRequest) => Promise<void>;
  pause: (id: string) => Promise<void>;
  resume: (id: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  /** Deletes saved titles; they leave the list at once and come back if the delete fails. */
  remove: (mediaIds: string[]) => Promise<void>;
}

let firstLoad: Promise<void> | null = null;

export const useTitleDownloadsStore = create<TitleDownloadsState>((set, get) => ({
  saved: [],
  loaded: false,
  jobs: {},
  finished: {},
  load: async () => {
    const saved = await listSavedTitles();
    set({ saved, loaded: true });
  },
  ensureLoaded: () => {
    if (get().loaded) return Promise.resolve();
    firstLoad ??= get()
      .load()
      .catch(() => {
        firstLoad = null;
      });
    return firstLoad;
  },
  update: (progress) => {
    const jobs = { ...get().jobs };
    const finished = { ...get().finished };
    if (UNFINISHED.has(progress.status)) jobs[progress.id] = progress;
    else delete jobs[progress.id];
    if (progress.status === "completed") finished[progress.id] = progress;
    else delete finished[progress.id];
    set({ jobs, finished });
    if (progress.status === "completed") void get().load().catch(() => undefined);
  },
  start: async (request) => {
    await startTitleDownload(request);
  },
  dismiss: (ids) => {
    const finished = { ...get().finished };
    for (const id of ids) delete finished[id];
    set({ finished });
  },
  pause: (id) => pauseTitleDownload(id),
  resume: (id) => resumeTitleDownload(id),
  cancel: (id) => cancelTitleDownload(id),
  remove: async (mediaIds) => {
    const before = get().saved;
    const gone = new Set(mediaIds);
    set({ saved: before.filter((title) => !gone.has(title.mediaId)) });
    try {
      await deleteSavedTitles(mediaIds);
    } catch (error) {
      set({ saved: before });
      throw error;
    }
  },
}));

/** The saved copy of a movie or episode, if there is one. */
export function savedTitleOf(saved: SavedTitle[], mediaId: string): SavedTitle | null {
  return saved.find((title) => title.mediaId === mediaId && title.available) ?? null;
}

/** The unfinished download of a movie or episode, if there is one. */
export function jobOf(jobs: Record<string, TitleDownloadProgress>, mediaId: string): TitleDownloadProgress | null {
  return Object.values(jobs).find((job) => job.mediaId === mediaId) ?? null;
}
