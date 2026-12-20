import { describe, expect, it } from "vitest";

import { BUILTIN_THEMES, type ThemeVariant } from "../themes";
import type { Rgb } from "../useDominantColor";
import { nowPlayingRowColors, nowPlayingRowStyle } from "./nowPlayingRow";
import { contrastRatio, mix, parseHex } from "./tone";

const COVERS: Record<string, Rgb> = {
  red: { r: 200, g: 30, b: 30 },
  orange: { r: 230, g: 140, b: 40 },
  yellow: { r: 240, g: 220, b: 60 },
  green: { r: 40, g: 150, b: 70 },
  blue: { r: 40, g: 90, b: 200 },
  purple: { r: 120, g: 50, b: 180 },
  pale: { r: 235, g: 225, b: 215 },
  dark: { r: 25, g: 28, b: 40 },
  grey: { r: 128, g: 128, b: 128 },
};

/** Theme containers are `color-mix(in srgb, #hex n%, colour)`. */
function paint(value: string): Rgb {
  const hex = parseHex(value);
  if (hex) return hex;
  const match = /^color-mix\(in srgb, (#\w{6}) (\d+)%, (.+)\)$/.exec(value.trim());
  if (!match) throw new Error(`unreadable colour ${value}`);
  return mix(paint(match[3]!), paint(match[1]!), Number(match[2]) / 100);
}

const VARIANTS: ThemeVariant[] = ["light", "dark", "amoled"];

describe("the playing row's colours", () => {
  it.each(VARIANTS)("stand out from the panel and stay readable in every %s theme", (variant) => {
    for (const theme of Object.values(BUILTIN_THEMES)) {
      const colors = theme.variants[variant];
      // What surface-panel paints: the low container on dark, the high one on light and AMOLED.
      const panel = paint(variant === "dark" ? colors.surfaceContainerLow : colors.surfaceContainerHigh);
      for (const [name, cover] of Object.entries(COVERS)) {
        const row = nowPlayingRowColors(cover, panel, paint(colors.onSurface));
        const at = `${theme.id} ${name}`;
        expect(contrastRatio(row.fill, panel), at).toBeGreaterThan(1.3);
        expect(contrastRatio(row.accent, panel), at).toBeGreaterThan(4.4);
        expect(contrastRatio(row.accent, row.fill), at).toBeGreaterThan(4.4);
        expect(contrastRatio(row.title, row.fill), at).toBeGreaterThan(6.5);
        expect(contrastRatio(row.detail, row.fill), at).toBeGreaterThan(4.4);
      }
    }
  });

  it("keeps a grey cover grey and a blue one blue", () => {
    const panel = { r: 23, g: 23, b: 23 };
    const ink = { r: 244, g: 244, b: 244 };
    const grey = nowPlayingRowColors(COVERS.grey!, panel, ink).fill;
    expect(Math.max(grey.r, grey.g, grey.b) - Math.min(grey.r, grey.g, grey.b)).toBeLessThanOrEqual(2);
    const blue = nowPlayingRowColors(COVERS.blue!, panel, ink).fill;
    expect(blue.b).toBeGreaterThan(blue.r);
  });

  it("moves the ink tokens onto the fill", () => {
    const style = nowPlayingRowStyle({
      fill: { r: 1, g: 2, b: 3 },
      accent: { r: 4, g: 5, b: 6 },
      title: { r: 7, g: 8, b: 9 },
      detail: { r: 10, g: 11, b: 12 },
    });
    expect(style).toMatchObject({
      backgroundColor: "rgb(1 2 3)",
      "--color-primary": "rgb(4 5 6)",
      "--color-chrome-neutral-100": "rgb(7 8 9)",
      "--color-chrome-neutral-500": "rgb(10 11 12)",
    });
  });
});
