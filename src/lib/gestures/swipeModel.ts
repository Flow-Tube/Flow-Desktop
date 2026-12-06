/*
  One sideways swipe from axis lock to lift, modelled on Gecko's SwipeTracker: the decision waits
  for the fingers to lift, and both distance and speed count, so a slow drag past the line and a
  quick short flick both navigate while sliding back cancels.
*/

/** Finger travel, in pixels, that counts as a whole swipe. */
export const SWIPE_FULL_PX = 720;
/** The share of a whole swipe that navigates on lift (180 px). At 120 px it went back too easily. */
export const SWIPE_LINE = 0.25;
/**
 * How much the lift speed, in whole swipes per second, adds to the distance. Below Gecko's 0.05
 * so that only a quick flick, not a medium-speed short swipe, goes back.
 */
export const SWIPE_SPEED_WEIGHT = 0.03;
/** Momentum events shrink steadily; this many shrinking events in a row means the fingers lifted. */
const DECAY_RUN = 3;
const DECAY_MIN = 0.75;
const DECAY_MAX = 0.99;
/** Wheel events can arrive closer together than a frame; speeds below this interval are noise. */
const MIN_INTERVAL_MS = 8;
/** Weight of the newest event in the smoothed speed. */
const SPEED_SMOOTHING = 0.6;

export interface Swipe {
  /** Sign of the content delta that moves the swipe forward toward the line. */
  sign: -1 | 1;
  /** Progress along the swipe in whole swipes, never below zero. */
  amount: number;
  /** Smoothed speed toward the line, in whole swipes per second. Negative means sliding back. */
  speed: number;
  /** The speed just before momentum began, which is the speed the fingers lifted at. */
  liftSpeed: number | null;
  lastAt: number;
  lastSize: number;
  decays: number;
}

export function newSwipe(travelPx: number, now: number): Swipe {
  return {
    sign: travelPx < 0 ? -1 : 1,
    amount: Math.abs(travelPx) / SWIPE_FULL_PX,
    speed: 0,
    liftSpeed: null,
    lastAt: now,
    lastSize: Math.abs(travelPx),
    decays: 0,
  };
}

/**
 * Adds one event's content delta. Returns true when the event shows the fingers already lifted:
 * only when `detectMomentum` is set, for platforms that give no lift signal of their own.
 */
export function feedSwipe(swipe: Swipe, deltaPx: number, now: number, detectMomentum: boolean): boolean {
  const step = (deltaPx * swipe.sign) / SWIPE_FULL_PX;
  const seconds = Math.max(MIN_INTERVAL_MS, now - swipe.lastAt) / 1000;
  swipe.lastAt = now;
  swipe.amount = Math.max(0, swipe.amount + step);
  const previousSpeed = swipe.speed;
  swipe.speed = swipe.speed * (1 - SPEED_SMOOTHING) + (step / seconds) * SPEED_SMOOTHING;

  const size = Math.abs(deltaPx);
  const ratio = swipe.lastSize > 0 ? size / swipe.lastSize : 0;
  swipe.lastSize = size;
  if (!detectMomentum) return false;
  if (ratio >= DECAY_MIN && ratio <= DECAY_MAX && step > 0) {
    if (swipe.decays === 0) swipe.liftSpeed = previousSpeed;
    swipe.decays += 1;
  } else {
    swipe.decays = 0;
    swipe.liftSpeed = null;
  }
  return swipe.decays >= DECAY_RUN;
}

/** Whether lifting the fingers now navigates. Fingers moving back at lift always cancel. */
export function swipeCommits(swipe: Swipe): boolean {
  const speed = swipe.liftSpeed ?? swipe.speed;
  if (speed < 0) return false;
  return swipe.amount + speed * SWIPE_SPEED_WEIGHT >= SWIPE_LINE;
}

/** Past the line the value keeps growing, ever more slowly, toward `limit`. */
export function rubberBand(overshoot: number, limit: number, stiffness = 0.55): number {
  if (overshoot <= 0 || limit <= 0) return 0;
  return limit * (1 - Math.exp((-overshoot * stiffness) / limit));
}

/** Distance toward the line: 0 at the start, 1 on it, more past it. */
export function swipeProgress(swipe: Swipe): number {
  return swipe.amount / SWIPE_LINE;
}
