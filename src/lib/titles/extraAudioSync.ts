/** The most a jump is aimed ahead to make up for the time it takes to start playing. */
const MAX_LEAD_SECONDS = 1.5;
/** Drift worth one quiet correction once things have settled; smaller is out of earshot. */
const FINE_DRIFT_SECONDS = 0.15;
/** How long after a correction before another fine one, so they never pile up. */
const FINE_EVERY_MS = 4000;

/**
 * The lead for the next jump, from the drift measured once the last one played: a track that came
 * back 0.4 s behind is aimed 0.4 s further ahead next time.
 */
export function nextLead(lead: number, drift: number): number {
  return Math.min(MAX_LEAD_SECONDS, Math.max(0, lead - drift));
}

/** Within tolerance but still audible, and long enough since the last correction. */
export function wantsFineRealign(drift: number, msSinceLastRealign: number): boolean {
  return Math.abs(drift) > FINE_DRIFT_SECONDS && msSinceLastRealign >= FINE_EVERY_MS;
}
