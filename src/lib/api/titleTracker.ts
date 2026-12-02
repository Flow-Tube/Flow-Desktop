import { invokeBackend } from "./errors";
import type { LibraryEntry } from "./titles";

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
