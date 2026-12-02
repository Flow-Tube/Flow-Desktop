import { invokeBackend } from "./errors";
import type { LibraryEntry, TitleKind } from "./titles";

/** Where a tracked title stands; the watchlist is Plan to watch. */
export type TrackStatus = "watching" | "plan" | "paused" | "dropped" | "completed";

export const TRACK_STATUSES: readonly TrackStatus[] = ["watching", "plan", "paused", "dropped", "completed"];

/** One change the viewer makes to a tracked title. Ratings go from 1 to 10, half stars on five. */
export type TrackChange =
  | { type: "status"; status: TrackStatus }
  | { type: "rating"; rating: number | null }
  | { type: "notes"; notes: string | null }
  | { type: "remind"; remind: boolean | null }
  | { type: "rewatches"; count: number };

/** Applies the change, adding the title when it isn't tracked yet; returns it as stored. */
export function trackTitle(entry: LibraryEntry, change: TrackChange): Promise<LibraryEntry> {
  return invokeBackend<LibraryEntry>("titles_track", { entry, change });
}

/** Rates one movie or episode, or clears its rating. */
export function rateTitleProgress(id: string, rating: number | null): Promise<void> {
  return invokeBackend<void>("titles_rate_progress", { id, rating });
}

export type DiarySource = "play" | "manual" | "bulk" | "file";

/** One watch in the diary. */
export interface DiaryEntry {
  id: number;
  /** The movie or episode; the show for a bulk mark. */
  mediaId: string;
  /** The movie, or the episode's show. */
  titleId: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  poster: string | null;
  season: number | null;
  episode: number | null;
  /** How many episodes a bulk mark covered. */
  episodes: number | null;
  /** null: watched before, date unknown. */
  watchedAt: number | null;
  rewatch: boolean;
  rating: number | null;
  note: string | null;
  source: DiarySource;
  createdAt: number;
}

export type DiaryKind = "all" | "movies" | "episodes";

/** A page of the diary, newest first, optionally of one title. */
export function getTitleDiary(kind: DiaryKind, titleId: string | null, offset: number, limit: number): Promise<DiaryEntry[]> {
  return invokeBackend<DiaryEntry[]>("titles_diary", { kind, title: titleId, offset, limit });
}

export interface DiaryInput {
  mediaId: string;
  title: string;
  poster: string | null;
  watchedAt: number | null;
  rewatch: boolean;
  rating: number | null;
  note: string | null;
}

/** Writes a watch in the diary; a rewatch of a whole movie or show also counts on the title. */
export function addDiaryLine(line: DiaryInput): Promise<DiaryEntry> {
  return invokeBackend<DiaryEntry>("titles_diary_add", { line });
}

export function editDiaryLine(id: number, watchedAt: number | null, rating: number | null, note: string | null): Promise<void> {
  return invokeBackend<void>("titles_diary_edit", { id, watchedAt, rating, note });
}

export function removeDiaryLine(id: number): Promise<void> {
  return invokeBackend<void>("titles_diary_remove", { id });
}

/** What a bulk mark did, so its Undo can take it back. */
export interface BulkMark {
  ids: string[];
  diaryId: number | null;
  previous: LibraryEntry | null;
  show: number;
}

/** Marks every aired episode up to one (earlier seasons included), or the whole show when `upTo` is null. */
export function markShowWatched(tmdb: number, upTo: { season: number; episode: number } | null): Promise<BulkMark> {
  return invokeBackend<BulkMark>("titles_mark_show", { tmdb, upTo });
}

export function undoBulkMark(mark: BulkMark): Promise<void> {
  return invokeBackend<void>("titles_undo_mark", { mark });
}
