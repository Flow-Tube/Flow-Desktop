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
