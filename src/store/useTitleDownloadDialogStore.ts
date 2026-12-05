import { create } from "zustand";

import type { DownloadTarget } from "../lib/titles/titleDownloadRequest";

/** One movie or episode, or a whole season (each episode finds its own stream when its turn comes). */
export type TitleDownloadDialog =
  | { kind: "one"; target: DownloadTarget }
  | { kind: "season"; label: string; artwork: string | null; targets: DownloadTarget[] };

interface TitleDownloadDialogState {
  dialog: TitleDownloadDialog | null;
  open: (dialog: TitleDownloadDialog) => void;
  close: () => void;
}

export const useTitleDownloadDialogStore = create<TitleDownloadDialogState>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));
