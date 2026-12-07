import type { LibraryEntry, MovieDetails, ShowDetails } from "../api/titles";

/** Whether a title's reminders are on: the viewer's own choice, else on while Watching (Q5). */
export function reminds(entry: Pick<LibraryEntry, "status" | "remind"> | null | undefined): boolean {
  if (!entry) return false;
  return entry.remind ?? entry.status === "watching";
}

const FINISHED_SHOWS = new Set(["Ended", "Canceled"]);

/**
 * Whether a reminder could still bring anything: a show still making episodes, a movie not out
 * in the content country yet. One already on stays offered, so it can be turned off.
 */
export function canRemind(details: { show: ShowDetails } | { movie: MovieDetails }, on: boolean, today: string): boolean {
  if (on) return true;
  if ("show" in details) return !FINISHED_SHOWS.has(details.show.status);
  const date = details.movie.localRelease ?? details.movie.releaseDate;
  return date === null || date >= today;
}
