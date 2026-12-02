import { invokeBackend } from "./errors";

/** `sure`: matched without asking; `likely`: the best guess, to review; `none`: nothing found. */
export type MatchConfidence = "sure" | "likely" | "none";

/** Which movie or episode a local video file is, with what the review list shows of the file. */
export interface LocalMatch {
  fileId: string;
  /** `title:m…` or `title:e…`; `null` when there's no title or the viewer said it isn't one. */
  mediaId: string | null;
  title: string;
  year: number | null;
  poster: string | null;
  confidence: MatchConfidence;
  /** The viewer confirmed or picked it. */
  confirmed: boolean;
  modifiedMs: number;
  matchedAt: number;
  fileName: string;
  /** The folders inside the library, "Shows/Breaking Bad/Season 01". */
  location: string;
  durationMs: number;
  /** What the file's name says, to start a search from; `null` for a sample or an extra. */
  nameTitle: string | null;
  nameSeason: number | null;
  nameEpisode: number | null;
}

/** What the viewer picked for a file. */
export interface MatchChoice {
  mediaId: string;
  title: string;
  year: number | null;
  poster: string | null;
}

/** Matches the library's new and changed videos; returns how many were written. */
export function runLocalMatching(): Promise<number> {
  return invokeBackend<number>("titles_local_match_run");
}

export function getLocalMatches(): Promise<LocalMatch[]> {
  return invokeBackend<LocalMatch[]>("titles_local_matches");
}

/** Keeps the viewer's choice; `null` says the file isn't a movie or an episode. */
export function setLocalMatch(fileId: string, choice: MatchChoice | null): Promise<void> {
  return invokeBackend<void>("titles_local_match_set", {
    fileId,
    mediaId: choice?.mediaId ?? null,
    title: choice?.title ?? "",
    year: choice?.year ?? null,
    poster: choice?.poster ?? null,
  });
}
