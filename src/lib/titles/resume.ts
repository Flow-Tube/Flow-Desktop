import type { TitleProgress } from "../api/titles";

/** Saved positions this close to either end start from the beginning. */
const RESUME_MIN_MS = 30_000;
const RESUME_MAX_SHARE = 0.95;

/** Where to start a movie or episode: where it was left, unless it was finished or barely begun. */
export function resumeAtSec(row: TitleProgress | undefined): number {
  if (!row || row.watched || row.positionMs < RESUME_MIN_MS || row.durationMs <= 0) return 0;
  return row.positionMs < row.durationMs * RESUME_MAX_SHARE ? row.positionMs / 1000 : 0;
}
