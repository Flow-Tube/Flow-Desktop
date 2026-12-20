import { asPlayed, compileBands, fractionOf, frequencyAt, magnitudeAt } from "./filterMath";
import { EqLimits, hasGain, type EqBand } from "./models";

/**
 * Where the equalizer graph puts things. The curve is every band added together, so a band's point
 * sits at the curve's level at its frequency, not at its own gain, as on Flow for Android. Dragging
 * works the other way: the band takes whatever gain brings the curve to the pointer.
 */

/** The curve's level, in dB, at `frequency`: `drawn` are the bands that shape the sound, bass boost included. */
export const curveLevel = (drawn: readonly EqBand[], frequency: number): number =>
  magnitudeAt(compileBands(asPlayed(drawn)), frequency);

/** How far `band` alone lifts the curve at `frequency`; nothing when it is off. */
const ownLevel = (band: EqBand, frequency: number): number => curveLevel([band], frequency);

/**
 * dB of gain per dB the curve moves at the band's own frequency: a peak reaches its full gain there,
 * a shelf half of it, and a low or high pass has no gain to give.
 */
const gainPerLevel = (band: EqBand): number => {
  if (!hasGain(band.type)) return 0;
  return band.type === "PEAK" ? 1 : 2;
};

/**
 * The gain that brings the curve to `level` at `frequency`, with `band` moved there. `drawn` is the
 * curve as it is now, `band` among it if it is on. Null when the band's gain can't move the curve.
 */
export function gainForLevel(drawn: readonly EqBand[], band: EqBand, frequency: number, level: number): number | null {
  const factor = gainPerLevel(band);
  if (factor === 0 || !band.enabled) return null;
  const others = curveLevel(drawn, frequency) - ownLevel(band, frequency);
  return (level - others) * factor;
}

/**
 * Where the curve is drawn: `points + 1` even steps across the axis, plus each band's frequency and
 * its sides, so a narrow peak is drawn at its true height instead of between two steps.
 */
export function curvePoints(drawn: readonly EqBand[], points: number): { fraction: number; level: number }[] {
  const played = asPlayed(drawn);
  const compiled = compileBands(played);
  const fractions = Array.from({ length: points + 1 }, (_, i) => i / points);
  for (const band of played) {
    if (!hasGain(band.type)) continue;
    for (const octaves of [0, 0.35, -0.35, 0.7, -0.7]) {
      const frequency = band.frequency * Math.pow(2, octaves / band.q);
      if (frequency > EqLimits.MIN_FREQUENCY && frequency < EqLimits.MAX_FREQUENCY) fractions.push(fractionOf(frequency));
    }
  }
  return fractions
    .sort((a, b) => a - b)
    .map((fraction) => ({ fraction, level: magnitudeAt(compiled, frequencyAt(fraction)) }));
}

const RANGES = [24, 36, 48];

/**
 * The graph's dB range: `base` while the curve fits, else the first wider step that holds it.
 * Only boosts and cuts count, since a low or high pass falls far below any range.
 */
export function fittingRange(drawn: readonly EqBand[], base: number): number {
  const shaped = drawn.filter((b) => hasGain(b.type));
  if (shaped.length === 0) return base;
  const tallest = curvePoints(shaped, 96).reduce((top, p) => Math.max(top, Math.abs(p.level)), 0);
  if (tallest <= base) return base;
  return RANGES.find((range) => range >= tallest) ?? RANGES[RANGES.length - 1]!;
}

/** Grid lines every 6 dB on a narrow graph and every 12 on a wide one, never on the edge. */
export function gridLines(range: number): number[] {
  const step = range <= 18 ? 6 : 12;
  const lines: number[] = [];
  for (let db = -Math.floor(range / step) * step; db <= range; db += step) {
    if (Math.abs(db) < range) lines.push(db + 0);
  }
  return lines;
}
