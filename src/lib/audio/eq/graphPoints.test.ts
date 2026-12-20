import { describe, expect, it } from "vitest";

import { BUILT_IN_EQ_PRESETS } from "./builtInPresets";
import { fractionOf, frequencyAt, magnitudeDb, asPlayed } from "./filterMath";
import { curveLevel, curvePoints, fittingRange, gainForLevel, gridLines } from "./graphPoints";
import { GraphicEq } from "./limits";
import { band, EqLimits } from "./models";

// The curve from the #1085 screenshot, read off its graphic sliders.
const reported = GraphicEq.curveOf([9.5, 7.5, 0, 12, 0, 12, -9, 0, 12, 0]).bands;

/** A small seeded generator, so a failure names a curve that can be run again. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

describe("equalizer graph points", () => {
  it("puts each point at the curve's level, which is not its own gain when neighbours overlap (#1085)", () => {
    const at500 = curveLevel(reported, 500);
    expect(at500).toBeCloseTo(4.81, 1);
    expect(reported[4]!.gain).toBe(0);
    expect(curveLevel(reported, 2_000)).toBeCloseTo(-5.92, 1);
  });

  it("finds the gain that brings the curve to the pointer, for peaks and shelves anywhere", () => {
    const next = random(7);
    const types = ["PEAK", "LOW_SHELF", "HIGH_SHELF"] as const;
    for (let run = 0; run < 1_000; run++) {
      const bands = Array.from({ length: 1 + Math.floor(next() * 8) }, () =>
        band(Math.round(frequencyAt(next())), (next() - 0.5) * 20, 0.3 + next() * 5, types[Math.floor(next() * 3)]!),
      );
      const index = Math.floor(next() * bands.length);
      const frequency = Math.round(frequencyAt(next()));
      const level = (next() - 0.5) * 30;
      const gain = gainForLevel(bands, bands[index]!, frequency, level)!;
      const moved = bands.map((b, i) => (i === index ? { ...b, frequency, gain } : b));
      expect(Math.abs(curveLevel(moved, frequency) - level), `run ${run}`).toBeLessThan(1e-6);
    }
  });

  it("counts bass boost and leaves switched-off bands out", () => {
    const boost = band(EqLimits.BASS_BOOST_FREQUENCY, 6, EqLimits.DEFAULT_SHELF_Q, "LOW_SHELF");
    const peak = band(63, 0);
    expect(curveLevel([peak, boost], 63)).toBeCloseTo(magnitudeDb(asPlayed([boost]), 63), 6);
    expect(curveLevel([peak, boost], 63)).toBeGreaterThan(2.5);
    const off = { ...band(1_000, 9), enabled: false };
    expect(curveLevel([off], 1_000)).toBe(0);
    expect(gainForLevel([off], off, 1_000, 5)).toBeNull();
  });

  it("gives a low or high pass no gain to drag", () => {
    expect(gainForLevel([], band(8_000, 0, 0.707, "LOW_PASS"), 8_000, 4)).toBeNull();
    expect(curveLevel([band(8_000, 0, 0.707, "LOW_PASS")], 8_000)).toBeCloseTo(-3.01, 1);
  });

  it("draws a narrow peak at its true height", () => {
    for (const q of [1.41, 5, 20]) {
      for (const frequency of [47, 1_234, 9_999]) {
        const bands = [band(frequency, 12, q)];
        const top = Math.max(...curvePoints(bands, 160).map((p) => p.level));
        expect(Math.abs(top - 12), `Q ${q} at ${frequency} Hz`).toBeLessThan(0.01);
      }
    }
  });

  it("samples in order across the whole axis, matching the filter maths", () => {
    const points = curvePoints(reported, 160);
    expect(points[0]!.fraction).toBe(0);
    expect(points[points.length - 1]!.fraction).toBe(1);
    for (let i = 1; i < points.length; i++) expect(points[i]!.fraction).toBeGreaterThanOrEqual(points[i - 1]!.fraction);
    const mid = points.find((p) => Math.abs(p.fraction - fractionOf(1_000)) < 1e-9)!;
    expect(mid.level).toBeCloseTo(magnitudeDb(asPlayed(reported), 1_000), 6);
  });

  it("keeps today's scale for every built-in preset, and widens only for a taller curve", () => {
    for (const preset of BUILT_IN_EQ_PRESETS) {
      expect(fittingRange(preset.curve.bands, 18), preset.id).toBe(18);
      expect(fittingRange(GraphicEq.fit(preset.curve).bands, 15), preset.id).toBe(15);
    }
    expect(fittingRange(GraphicEq.curveOf(Array(10).fill(12)).bands, 15)).toBe(24);
    expect(fittingRange([band(1_000, 24, 1), band(1_100, 24, 1)], 18)).toBe(48);
    expect(fittingRange([band(1_000, 0, 0.707, "HIGH_PASS")], 15)).toBe(15);
  });

  it("draws grid lines inside the range", () => {
    expect(gridLines(15)).toEqual([-12, -6, 0, 6, 12]);
    expect(gridLines(18)).toEqual([-12, -6, 0, 6, 12]);
    expect(gridLines(24)).toEqual([-12, 0, 12]);
    expect(gridLines(36)).toEqual([-24, -12, 0, 12, 24]);
  });
});
