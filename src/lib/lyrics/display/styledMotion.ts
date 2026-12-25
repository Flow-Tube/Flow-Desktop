import type { LyricsAnimation } from "../useLyricsLook";
import { CADENCE_EXIT_MS, exitFill, type CadenceFrame } from "./cadence";
import { GLOW_LEVELS, GLOW_SHADOW_SHIFT_PX, type KaraokeCell, type KaraokeGeometry, type KaraokePaint, type KaraokeWord } from "./karaoke";

/** Port of Android's LyricsMotion.kt, KaraokeHeldWord.kt and KaraokeBraccato.kt, for a 2D canvas. */

/** CSS's cubic-bezier(x1, y1, x2, y2). */
function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const curve = (s: number, a: number, b: number) => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 18; i++) {
      const middle = (low + high) / 2;
      if (curve(middle, x1, x2) < t) low = middle;
      else high = middle;
    }
    return curve((low + high) / 2, y1, y2);
  };
}

const EASE = bezier(0.25, 0.1, 0.25, 1);
const EASE_IN_OUT = bezier(0.42, 0, 0.58, 1);
const EASE_OUT = bezier(0, 0, 0.58, 1);
const FAST_OUT_SLOW_IN = bezier(0.4, 0, 0.2, 1);

interface StyledMotion {
  /** How high text rises, in em. */
  peakEm: number;
  /** When a rise crests, as a share of its wave, and how much of the height stays afterwards. */
  crest: number;
  settle: number;
  waveMinMs: number;
  waveMaxMs: number;
  rise: (t: number) => number;
  /** How far the fill trails the timing, as a share of the word. */
  fillLag: number;
  exitMs: number;
}

const APPLE: StyledMotion = {
  peakEm: 0.06, crest: 0.5, settle: 1, waveMinMs: 500, waveMaxMs: 1100, rise: FAST_OUT_SLOW_IN, fillLag: 0, exitMs: 600,
};
const BRACCATO: StyledMotion = {
  peakEm: 0.05, crest: 0.4, settle: 0.4, waveMinMs: 900, waveMaxMs: 2400, rise: EASE_IN_OUT, fillLag: 0.2, exitMs: 500,
};

const motionOf = (animation: LyricsAnimation): StyledMotion | null =>
  animation === "apple_music" ? APPLE : animation === "braccato" ? BRACCATO : null;

/** Whether a style draws a line letter by letter, for which the line's layout has to know its letters. */
export const drawsLetters = (animation: LyricsAnimation): boolean => animation === "cadence" || motionOf(animation) !== null;

/** How long a line drawn letter by letter takes to let go once the next one starts. */
export const lineExitMs = (animation: LyricsAnimation): number => motionOf(animation)?.exitMs ?? CADENCE_EXIT_MS;

// --- Apple Music's held word ----------------------------------------------

const HELD_MIN_MS = 1000;
const HELD_MAX_LETTERS = 7;
const HELD_RISE_EM = 0.035;
const HELD_SPREAD_EM = 0.05;
const HELD_SWELL = 0.1;

/** A critically damped spring's step response, settling in about `responseSec`. */
function spring(seconds: number, responseSec: number): number {
  if (seconds <= 0) return 0;
  const i = (2 * Math.PI * seconds) / Math.max(0.001, responseSec);
  return 1 - (1 + i) * Math.exp(-i);
}

/** Where a letter of a held word stands: its lift from 0 to 1, and its swell, which comes and goes. */
export function heldLetter(positionMs: number, wordStartMs: number, wordMs: number, letter: number, letters: number) {
  const seconds = Math.max(0.001, wordMs / 1000);
  const delay = Math.min((seconds / letters) * 0.4, 0.4);
  const hold = (2 * seconds) / letters;
  const response = Math.min(3, seconds);
  const time = (positionMs - wordStartMs) / 1000 - (letter + 1) * delay;
  if (time <= 0) return { lift: 0, swell: 0 };
  const lift = spring(time, response);
  const strength = Math.min(1, Math.max(0, seconds - 1));
  return { lift, swell: time >= hold + response * 2 ? 0 : lift * (1 - spring(time - hold, response)) * strength };
}

/** How bright a held word glows: it flares early and fades slowly. */
function heldGlow(share: number): number {
  if (share <= 0 || share >= 1) return 0;
  if (share < 0.15) return (0.8 * share) / 0.15;
  if (share < 0.3) return 0.8 + (0.2 * (share - 0.15)) / 0.15;
  if (share < 0.6) return 1 - (0.7 * (share - 0.3)) / 0.3;
  return (0.3 * (1 - share)) / 0.4;
}

const isHeld = (cell: KaraokeCell, word: KaraokeWord): boolean =>
  cell.letters !== null && cell.widthFraction === 1 && cell.letters.length <= HELD_MAX_LETTERS && word.endMs - word.startMs >= HELD_MIN_MS;

// --- Braccato's long words --------------------------------------------------

const LONG_WORD_MS = 1500;
const LETTER_POP = 0.11;
const WOBBLE_MS = 1000;
const WOBBLE_PEAK = 0.125;
const WOBBLE_SETTLE = 0.75;
const WOBBLE_SHIFT_EM = 0.05;
const WOBBLE_STRETCH = 0.025;

/** How far a word sways as it starts: out quickly, back by three quarters of a second. */
export function wobbleShare(elapsedMs: number): number {
  if (elapsedMs <= 0 || elapsedMs >= WOBBLE_MS) return 0;
  const p = EASE(elapsedMs / WOBBLE_MS);
  if (p < WOBBLE_PEAK) return p / WOBBLE_PEAK;
  return p < WOBBLE_SETTLE ? 1 - EASE_IN_OUT((p - WOBBLE_PEAK) / (WOBBLE_SETTLE - WOBBLE_PEAK)) : 0;
}

/** How large a long word's glow still is: widest as the word starts, gone a little after it ends. */
export function shrinkingGlow(elapsedMs: number, wordMs: number): number {
  const length = wordMs * 1.2;
  if (wordMs <= LONG_WORD_MS || elapsedMs < 0 || elapsedMs >= length) return 0;
  return Math.max(0, 1 - EASE(elapsedMs / length));
}

// --- Drawing -----------------------------------------------------------------

/** How far a letter is on its wave, which starts as the fill's soft edge reaches it; below 0 before that. */
function wavePhase(position: number, word: KaraokeWord, from: number, to: number, feather: number, motion: StyledMotion): number {
  const duration = Math.max(1, word.endMs - word.startMs);
  const touch = word.startMs + duration * (from - feather);
  const lit = word.startMs + duration * (to + feather);
  const wave = Math.min(motion.waveMaxMs, Math.max(motion.waveMinMs, (lit - touch) / motion.crest));
  return (position - touch) / wave;
}

function waveLift(phase: number, motion: StyledMotion): number {
  if (phase <= 0) return 0;
  if (phase < motion.crest) return motion.rise(phase / motion.crest);
  if (phase >= 1) return motion.settle;
  return 1 - (1 - motion.settle) * EASE_OUT((phase - motion.crest) / (1 - motion.crest));
}

function fillOf(geometry: KaraokeGeometry, cell: KaraokeCell, frame: CadenceFrame, motion: StyledMotion): number {
  const position = frame.position;
  if (position === null) return 0;
  const word = cell.word >= 0 ? geometry.words[cell.word] : undefined;
  let progress: number;
  if (!word) progress = position >= (geometry.words[cell.wordBefore]?.endMs ?? Number.POSITIVE_INFINITY) ? 1 : 0;
  else progress = (position - word.startMs) / Math.max(1, word.endMs - word.startMs) - motion.fillLag;
  progress = Math.min(1, Math.max(0, progress));
  return frame.exit >= 0 ? Math.max(progress, exitFill(frame.exit)) : progress;
}

/** One frame of a line in the manner of Apple Music or of BetterLyrics' Braccato. */
export function drawStyled(
  ctx: CanvasRenderingContext2D,
  geometry: KaraokeGeometry,
  paint: KaraokePaint,
  frame: CadenceFrame,
  animation: LyricsAnimation,
  textSize: number,
): void {
  const motion = motionOf(animation);
  if (!motion) return;
  for (const cell of geometry.cells) {
    const row = geometry.rows[cell.row]!;
    const word = cell.word >= 0 ? geometry.words[cell.word] : undefined;
    const progress = fillOf(geometry, cell, frame, motion);
    const cellProgress = Math.min(1, Math.max(0, (progress - cell.startFraction) / cell.widthFraction));
    const inkWidth = cell.inkRight - cell.inkLeft;
    const front = cell.rtl ? cell.inkRight - inkWidth * cellProgress : cell.inkLeft + inkWidth * cellProgress;
    const filling = cellProgress > 0 && cellProgress < 1;
    const centre = (cell.inkLeft + cell.inkRight) / 2;
    const position = frame.position;
    const elapsed = word && position !== null ? position - word.startMs : -1;
    const wordMs = word ? word.endMs - word.startMs : 0;
    const feather = word ? frame.featherPx / 2 / word.inkWidth : 0;
    const peak = motion.peakEm * textSize;

    ctx.save();
    ctx.direction = row.row.rtl ? "rtl" : "ltr";
    ctx.translate(0, row.baseline);
    if (motion === BRACCATO && elapsed >= 0) {
      const sway = wobbleShare(elapsed) * frame.lineLift;
      ctx.translate(centre + sway * WOBBLE_SHIFT_EM * textSize, 0);
      ctx.scale(1 + sway * WOBBLE_STRETCH, 1);
      ctx.translate(-centre, 0);
    }
    if (frame.glow && frame.exit < 0 && word && cell.glowText !== null && elapsed >= 0) {
      const share = motion === BRACCATO ? shrinkingGlow(elapsed, wordMs) : heldGlow(elapsed / (wordMs * 1.6));
      drawGlow(ctx, cell, paint, share, motion === BRACCATO);
    }

    ctx.fillStyle = filling ? (cell.rtl ? paint.backward : paint.forward) : cellProgress >= 1 ? paint.sung : paint.unsung;
    // The gradient is fixed around x = 0; moving the origin to the front slides it into place.
    const shift = filling ? front : 0;
    const letters = cell.letters;
    const held = motion === APPLE && word !== undefined && isHeld(cell, word);
    const perLetter = word !== undefined && letters !== null && position !== null && frame.lineLift !== 0 && elapsed >= -wordMs * feather
      && (held || motion === BRACCATO);
    if (perLetter) {
      letters.forEach((letter, index) => {
        let lift: number;
        let dx = 0;
        let grow = 1;
        if (held) {
          const place = cell.rtl ? letters.length - 1 - index : index;
          const pose = heldLetter(position, word.startMs, wordMs, place, letters.length);
          const swell = pose.swell * frame.lineLift;
          const half = Math.max(1, (letters.length - 1) / 2);
          lift = pose.lift * peak * frame.lineLift + HELD_RISE_EM * textSize * swell;
          dx = ((index - (letters.length - 1) / 2) / half) * HELD_SPREAD_EM * textSize * swell;
          grow = 1 + HELD_SWELL * swell;
        } else {
          const phase = wavePhase(position, word, letter.from, letter.to, feather, motion);
          const share = waveLift(phase, motion);
          lift = share * peak * frame.lineLift;
          // A letter of a long word swells to its crest and is back at its size once it has settled.
          if (wordMs > LONG_WORD_MS && phase > 0 && phase < 1) {
            const pop = phase < motion.crest ? share : 1 - EASE_OUT((phase - motion.crest) / (1 - motion.crest));
            grow = 1 + LETTER_POP * pop * frame.lineLift;
          }
        }
        const width = (letter.to - letter.from) * word.inkWidth;
        const middle = letter.x + width / 2;
        ctx.save();
        ctx.translate(middle + dx, -lift);
        ctx.scale(grow, grow);
        ctx.translate(shift - middle, 0);
        ctx.fillText(letter.text, letter.x - shift, 0);
        ctx.restore();
      });
    } else {
      const lift = word && position !== null
        ? waveLift(wavePhase(position, word, cell.startFraction, cell.startFraction + cell.widthFraction, feather, motion), motion) * peak * frame.lineLift
        : 0;
      ctx.beginPath();
      ctx.rect(cell.clipLeft, -row.baseline - frame.overscan, cell.clipRight - cell.clipLeft, frame.height + frame.overscan * 2);
      ctx.clip();
      ctx.translate(shift, -lift);
      ctx.fillText(row.row.text, row.x - shift, 0);
    }
    ctx.restore();
  }
}

function drawGlow(ctx: CanvasRenderingContext2D, cell: KaraokeCell, paint: KaraokePaint, share: number, shrinks: boolean): void {
  if (share <= 0) return;
  ctx.save();
  // Shadows ignore the canvas transform, so they are given in device pixels.
  const scale = typeof ctx.getTransform === "function" ? ctx.getTransform().a : 1;
  ctx.shadowColor = paint.glowColors[Math.min(GLOW_LEVELS - 1, Math.floor((shrinks ? Math.min(1, share * 2) : share) * GLOW_LEVELS))]!;
  ctx.shadowBlur = paint.glowBlur * scale * (shrinks ? 0.4 + 1.6 * share : 1);
  ctx.shadowOffsetX = GLOW_SHADOW_SHIFT_PX * scale;
  ctx.fillStyle = paint.sung;
  ctx.fillText(cell.glowText!, cell.inkLeft - GLOW_SHADOW_SHIFT_PX, 0);
  ctx.restore();
}
