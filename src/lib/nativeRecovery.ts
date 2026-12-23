/**
 * How often a video that stopped gets new links. Several stops at the same place mean the links aren't
 * what is wrong; a stop further on is a new problem, as with a wall that comes back after minutes.
 */
export type Recoveries = { videoId: string; position: number; count: number };

const MAX_AT_ONE_PLACE = 3;
/** Closer to the last stop than this counts as the same place. */
const SAME_PLACE_SECONDS = 30;

const isSamePlace = (last: Recoveries | null, videoId: string, position: number): last is Recoveries =>
  last?.videoId === videoId && Math.abs(position - last.position) < SAME_PLACE_SECONDS;

export function mayRecover(last: Recoveries | null, videoId: string, position: number): boolean {
  return !isSamePlace(last, videoId, position) || last.count < MAX_AT_ONE_PLACE;
}

export function recordRecovery(last: Recoveries | null, videoId: string, position: number): Recoveries {
  // The place stays where it first stopped, so creeping on a second per try still ends.
  return isSamePlace(last, videoId, position) ? { ...last, count: last.count + 1 } : { videoId, position, count: 1 };
}
