import type { TitleKind } from "../api/titles";

export function titlePath(kind: TitleKind, tmdb: number): string {
  return `/titles/${kind}/${tmdb}`;
}
