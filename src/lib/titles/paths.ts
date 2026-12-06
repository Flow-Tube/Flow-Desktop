import type { TitleKind } from "../api/titles";

export function titlePath(kind: TitleKind, tmdb: number): string {
  return `/titles/${kind}/${tmdb}`;
}

export function personPath(tmdb: number): string {
  return `/titles/person/${tmdb}`;
}

/** A voice actor's page, from AniList. */
export function anilistStaffPath(id: number): string {
  return `/titles/person/anilist/${id}`;
}

/** The page a movie, show or episode id opens: an episode opens its show at that episode. */
export function titleIdPath(id: string): string | null {
  const match = /^title:(?:m(\d+)|t(\d+)|e(\d+):(\d+):(\d+))$/.exec(id);
  if (!match) return null;
  if (match[1]) return titlePath("movie", Number(match[1]));
  if (match[2]) return titlePath("tv", Number(match[2]));
  return `${titlePath("tv", Number(match[3]))}?season=${match[4]}&episode=${match[5]}`;
}
