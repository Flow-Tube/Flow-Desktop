import type { LibraryEntry, PersonCredit, TitleKind } from "../api/titles";
import type { TitleFacts } from "../api/titleFacts";

/** How much of a person's or studio's work the viewer has finished. */
export interface WatchedProgress {
  watched: number;
  total: number;
}

/** The ids of titles of `kind` the viewer marked Completed. */
export function completedIds(library: LibraryEntry[], kind: TitleKind): Set<string> {
  return new Set(library.filter((entry) => entry.kind === kind && entry.status === "completed").map((entry) => entry.id));
}

/**
 * The released films a person is known for: the ones they directed when directing is what they
 * are known for (not assisting on someone else's), else every film in that department.
 */
export function personFilms(credits: PersonCredit[], department: string, today: string): Set<string> {
  return new Set(
    credits
      .filter(
        (credit) =>
          credit.title.kind === "movie" &&
          credit.department === department &&
          (department !== "Directing" || credit.role === "Director") &&
          credit.date !== null &&
          credit.date <= today,
      )
      .map((credit) => credit.title.id),
  );
}

/** Finished titles out of `films`; null while there's nothing finished to show. */
export function progressOf(films: Set<string>, completed: Set<string>): WatchedProgress | null {
  let watched = 0;
  for (const id of films) if (completed.has(id)) watched += 1;
  return watched > 0 ? { watched, total: films.size } : null;
}

/** A film shorter than this is a short, which a studio's count leaves out (the Academy's line). */
export const FEATURE_MINUTES = 40;

/**
 * Finished titles a studio or network made, by the companies each title's facts list, out of
 * TMDB's count of its released work. A studio's count is of feature films, so finished shorts are
 * left out the same way. Never more than the count, which leaves some titles out.
 */
export function companyProgress(
  facts: Record<string, TitleFacts>,
  completed: Set<string>,
  company: number,
  total: number,
  minRuntime = 0,
): WatchedProgress | null {
  let watched = 0;
  for (const id of completed) {
    const fact = facts[id];
    if (fact?.companies.includes(company) && (fact.runtime === null || fact.runtime >= minRuntime)) watched += 1;
  }
  return watched > 0 && total > 0 ? { watched: Math.min(watched, total), total } : null;
}
