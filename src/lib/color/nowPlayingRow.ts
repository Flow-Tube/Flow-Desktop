import { css, ensureContrastOn, mix, tone, withTone } from "./tone";
import type { Rgb } from "../useDominantColor";

export interface NowPlayingRowColors {
  fill: Rgb;
  /** The bar at the row's edge, its label and its number. */
  accent: Rgb;
  title: Rgb;
  detail: Rgb;
}

const FILL_CHROMA = 36;

/**
 * The playing row of a queue in its thumbnail's colour. Only the hue comes from the cover: the tones
 * come from the panel, so a black, white or grey cover stands out and reads as well as a vivid one.
 */
export function nowPlayingRowColors(cover: Rgb, panel: Rgb, ink: Rgb): NowPlayingRowColors {
  const panelTone = tone(panel);
  const dark = panelTone < 50;
  const fill = withTone(cover, dark ? Math.max(30, panelTone + 18) : Math.min(82, panelTone - 12), FILL_CHROMA);
  const title = ensureContrastOn(ink, fill, 7);
  return {
    fill,
    accent: ensureContrastOn(ensureContrastOn(withTone(cover, dark ? 80 : 35), fill, 4.5), panel, 4.5),
    title,
    detail: ensureContrastOn(mix(title, fill, 0.25), fill, 4.5),
  };
}

/** The row's fill, and the theme tokens inside it moved onto that fill, so its content needs no colours of its own. */
export function nowPlayingRowStyle({ fill, accent, title, detail }: NowPlayingRowColors): Record<string, string> {
  const style: Record<string, string> = {
    backgroundColor: css(fill),
    "--color-primary": css(accent),
    "--color-surface-container-high": css(mix(fill, title, 0.12)),
    "--color-surface-container-highest": css(mix(fill, title, 0.18)),
  };
  for (const step of [50, 100, 200]) style[`--color-chrome-neutral-${step}`] = css(title);
  for (const step of [300, 400, 500, 600]) style[`--color-chrome-neutral-${step}`] = css(detail);
  return style;
}
