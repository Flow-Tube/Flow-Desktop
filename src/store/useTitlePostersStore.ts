import { create } from "zustand";

import { getPickedPosters, pickPoster, type PosterChoice, type TitleKind } from "../lib/api/titles";
import { getString } from "../lib/i18n/index";
import { useUiStore } from "./useUiStore";

/** A movie or show the poster picker is open for. */
export interface PosterTarget {
  kind: TitleKind;
  tmdb: number;
  title: string;
  /** TMDB's own poster, what Reset goes back to. */
  poster: string | null;
}

interface TitlePostersState {
  /** Picked posters as URLs by `kind:tmdb`. */
  picked: Record<string, string>;
  loaded: boolean;
  load: () => Promise<void>;
  /** Shows the pick at once; goes back if the save fails. `null` goes back to TMDB's poster. */
  pick: (target: PosterTarget, choice: PosterChoice | null) => Promise<void>;
  picking: PosterTarget | null;
  openPicker: (target: PosterTarget) => void;
  closePicker: () => void;
}

export const posterKey = (kind: TitleKind, tmdb: number) => `${kind}:${tmdb}`;

export const useTitlePostersStore = create<TitlePostersState>((set, get) => ({
  picked: {},
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    set({ loaded: true });
    try {
      const picked = await getPickedPosters();
      set((state) => ({ picked: { ...picked, ...state.picked } }));
    } catch (error) {
      console.warn("Failed to read picked posters", error);
      set({ loaded: false });
    }
  },
  pick: async (target, choice) => {
    const key = posterKey(target.kind, target.tmdb);
    const previous = get().picked;
    const next = { ...previous };
    if (choice) next[key] = choice.url;
    else delete next[key];
    set({ picked: next });
    try {
      await pickPoster(target.kind, target.tmdb, choice?.path ?? null);
    } catch (error) {
      console.error("Failed to save the poster", error);
      set({ picked: previous });
      useUiStore.getState().showToast({ variant: "error", message: getString("titles_save_failed") });
    }
  },
  picking: null,
  openPicker: (target) => set({ picking: target }),
  closePicker: () => set({ picking: null }),
}));
