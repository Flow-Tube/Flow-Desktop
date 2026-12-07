import { create } from "zustand";

import type { TitleKind } from "../lib/api/titles";

/** A movie or episode the user asked to watch; the source picker and player work from it. */
export interface WatchRequest {
  /** `title:m…` or `title:e…`. */
  mediaId: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  /** The episode line under a show's name. */
  detail: string | null;
  episode: { season: number; number: number } | null;
}

interface TitleWatchState {
  request: WatchRequest | null;
  watch: (request: WatchRequest) => void;
  dismiss: () => void;
}

export const useTitleWatchStore = create<TitleWatchState>((set) => ({
  request: null,
  watch: (request) => set({ request }),
  dismiss: () => set({ request: null }),
}));
