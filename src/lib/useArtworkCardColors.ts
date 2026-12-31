import { useMemo, type CSSProperties } from 'react';

import { luminance, parseHex } from './color/tone';
import { cardScheme } from './lyrics/palette';
import { useArtworkSwatches } from './useArtworkSwatches';
import type { Rgb } from './useDominantColor';
import { useTheme } from './useTheme';

const css = ({ r, g, b }: Rgb) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;

/**
 * A card in its cover's own colours, light or dark with the app, as CSS variables. Until the cover
 * is read, and for one that can't be, they are the app's.
 */
export function useArtworkCardColors(cover: string | null | undefined): CSSProperties {
  const swatches = useArtworkSwatches(cover);
  const { theme, variant } = useTheme();
  const background = theme.variants[variant].background;

  return useMemo(() => {
    const seed = swatches?.accent ?? swatches?.base;
    if (!seed) {
      return {
        '--card': 'var(--color-surface-container-high)',
        '--on-card': 'var(--color-on-surface)',
        '--card-accent': 'var(--color-primary)',
        '--on-card-accent': 'var(--color-on-primary)',
      } as CSSProperties;
    }
    const scheme = cardScheme(seed, luminance(parseHex(background) ?? { r: 0, g: 0, b: 0 }) > 0.5);
    return {
      '--card': css(scheme.primaryContainer),
      '--on-card': css(scheme.onPrimaryContainer),
      '--card-accent': css(scheme.primary),
      '--on-card-accent': css(scheme.onPrimary),
    } as CSSProperties;
  }, [swatches, background]);
}
