import { create } from "zustand";

import type { StringKey } from "../lib/i18n/index";

interface SettingsSearchState {
  query: string;
  setQuery: (query: string) => void;
  clearQuery: () => void;
  /** The result being opened, so a page with several views can open on the one that holds it. */
  opening: StringKey | null;
  setOpening: (opening: StringKey | null) => void;
}

export const useSettingsSearchStore = create<SettingsSearchState>((set) => ({
  query: "",
  setQuery: (query: string) => set({ query }),
  clearQuery: () => set({ query: "" }),
  opening: null,
  setOpening: (opening) => set({ opening }),
}));
