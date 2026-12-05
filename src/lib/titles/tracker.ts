import type { LibraryEntry, TitleKind } from "../api/titles";
import type { TrackChange, TrackStatus } from "../api/titleTracker";

/** What any card or page knows about a title, enough to track it. */
export interface TrackableTitle {
  id: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
}

/** A title not tracked yet, as Plan to watch with nothing set. */
export function untrackedEntry(title: TrackableTitle, now: number): LibraryEntry {
  return {
    id: title.id,
    kind: title.kind,
    tmdb: title.tmdb,
    title: title.title,
    year: title.year,
    poster: title.poster,
    addedAt: now,
    status: "plan",
    rating: null,
    notes: null,
    rewatches: 0,
    startedAt: null,
    finishedAt: null,
    remind: null,
    updatedAt: now,
  };
}

function withStatus(entry: LibraryEntry, status: TrackStatus, now: number): LibraryEntry {
  if (entry.status === status) return entry;
  if (status === "watching") return { ...entry, status, startedAt: entry.startedAt ?? now };
  if (status === "completed") return { ...entry, status, startedAt: entry.startedAt ?? now, finishedAt: now };
  return { ...entry, status };
}

/** The entry after `change`, as the backend stores it: a rating on an untracked title means it was seen. */
export function applyTrackChange(current: LibraryEntry | null, title: TrackableTitle, change: TrackChange, now: number): LibraryEntry {
  let entry = current ?? untrackedEntry(title, now);
  if (!current && change.type === "rating" && change.rating !== null) entry = withStatus(entry, "completed", now);
  switch (change.type) {
    case "status":
      return withStatus(entry, change.status, now);
    case "rating":
      return { ...entry, rating: change.rating };
    case "notes":
      return { ...entry, notes: change.notes?.trim() || null };
    case "remind":
      return { ...entry, remind: change.remind };
    case "rewatches":
      return { ...entry, rewatches: Math.max(0, Math.min(999, change.count)) };
  }
}
