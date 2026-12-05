import type { PersonCredit } from "../api/titles";

export type FilmKind = "all" | "movie" | "tv";

/** Credits of one department and kind, by year, newest first; undated (announced) ones lead as `null`. */
export function creditsByYear(credits: PersonCredit[], department: string, kind: FilmKind): Array<{ year: string | null; credits: PersonCredit[] }> {
  const groups = new Map<string | null, PersonCredit[]>();
  for (const credit of credits) {
    if (credit.department !== department || (kind !== "all" && credit.title.kind !== kind)) continue;
    const year = credit.date?.slice(0, 4) ?? null;
    groups.set(year, [...(groups.get(year) ?? []), credit]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : b.localeCompare(a)))
    .map(([year, list]) => ({ year, credits: list }));
}
