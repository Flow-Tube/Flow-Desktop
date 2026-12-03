import { rubberBand } from "./swipeModel";

/** The pane the badge sits in: the routed page, not the side rail. Set on PageWrapper's <main>. */
export const PAGE_PANE_ID = "flow-page-pane";

/** How far outside the pane's edge the badge starts. */
export const BADGE_HIDDEN_PX = 60;
/** The badge is fully in by this share of the way to the line, so it settles before the line. */
const ENTRY_AT = 0.75;
/** How far past its resting place the badge can be pulled beyond the line. */
const OVERSHOOT_PX = 12;
/** Where the badge goes after a commit: a little further in as it fades. */
export const BADGE_COMMIT_PX = 12;

export interface BadgeFrame {
  /** Distance from the badge's resting place toward the middle of the pane, in pixels. */
  inward: number;
  /** 0 to 1 as the badge comes in; also drives the edge glow. */
  entry: number;
  opacity: number;
  /** How much of the ring is drawn, out of 100. */
  ring: number;
}

const easeInOut = (x: number) => -(Math.cos(Math.PI * Math.min(Math.max(x, 0), 1)) - 1) / 2;

/** The badge for a swipe `progress` of the way to the line (1 on it, more past it). */
export function badgeFrame(progress: number, reducedMotion: boolean): BadgeFrame {
  const entry = Math.min(Math.max(progress, 0) / ENTRY_AT, 1);
  const overshoot = rubberBand((progress - 1) * 40, OVERSHOOT_PX);
  return {
    // With reduced motion the badge fades in where it rests instead of sliding.
    inward: reducedMotion ? 0 : (entry - 1) * BADGE_HIDDEN_PX + overshoot,
    entry,
    opacity: reducedMotion ? entry : 1,
    ring: easeInOut(Math.min(progress, 1)) * 100,
  };
}

/** The pane edge a swipe's badge shows at: back is at the start of the line, forward at its end. */
export function badgeSide(delta: -1 | 1, rtl: boolean): "left" | "right" {
  return delta < 0 !== rtl ? "left" : "right";
}
