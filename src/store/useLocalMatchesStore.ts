import { create } from "zustand";

import { getLocalMatches, runLocalMatching, setLocalMatch, type LocalMatch, type MatchChoice } from "../lib/api/titleLocalMatches";
import { SETTINGS } from "../lib/settings/schema";
import { getSettingValue } from "./useAppSettingsStore";

/** A match the viewer should look at: a guess, or nothing found for a name that reads as a title. */
export function needsReview(match: LocalMatch): boolean {
  return !match.confirmed && match.confidence !== "sure" && match.nameTitle !== null;
}

interface LocalMatchesState {
  matches: LocalMatch[];
  loaded: boolean;
  running: boolean;
  load: () => Promise<void>;
  /** Matches new and changed files; nothing while Movies & TV is off. */
  run: () => Promise<void>;
  /** The viewer's choice for a file; `null` for "not a title". */
  choose: (fileId: string, choice: MatchChoice | null) => Promise<void>;
}

function chosen(match: LocalMatch, choice: MatchChoice | null): LocalMatch {
  return {
    ...match,
    mediaId: choice?.mediaId ?? null,
    title: choice?.title ?? "",
    year: choice?.year ?? null,
    poster: choice?.poster ?? null,
    confidence: choice ? "sure" : "none",
    confirmed: true,
  };
}

export const useLocalMatchesStore = create<LocalMatchesState>((set, get) => ({
  matches: [],
  loaded: false,
  running: false,

  load: async () => {
    if (getSettingValue(SETTINGS.TITLES_ENABLED) !== "true") return;
    try {
      set({ matches: await getLocalMatches(), loaded: true });
    } catch (error) {
      console.error("Failed to read local file matches", error);
      set({ loaded: true });
    }
  },

  run: async () => {
    if (get().running || getSettingValue(SETTINGS.TITLES_ENABLED) !== "true") return;
    set({ running: true });
    try {
      await runLocalMatching();
    } catch (error) {
      console.error("Failed to match local files", error);
    } finally {
      set({ running: false });
    }
    await get().load();
  },

  choose: async (fileId, choice) => {
    const before = get().matches;
    set({ matches: before.map((match) => (match.fileId === fileId ? chosen(match, choice) : match)) });
    try {
      await setLocalMatch(fileId, choice);
    } catch (error) {
      set({ matches: before });
      throw error;
    }
  },
}));
