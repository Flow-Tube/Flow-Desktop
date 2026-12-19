import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { nowPlayingRowColors, nowPlayingRowStyle } from "./color/nowPlayingRow";
import { parseComputedColor, resolveCssColors } from "./color/resolveCssColor";
import { useArtworkSwatches } from "./useArtworkSwatches";
import { useCoverColorSample } from "./useCoverColorSample";

const PANEL_COLORS = ["var(--color-surface-row)", "var(--color-on-surface)", "var(--color-primary)"];

/**
 * The playing row's colours, from its thumbnail and the `surface-panel` that `panelRef` is in: the
 * theme's own, or the cover's inside the music player. The theme's primary stands in while the
 * thumbnail loads or when it can't be read.
 */
export function useNowPlayingRowStyle(
  thumbnailUrl: string | null | undefined,
  panelRef: RefObject<HTMLElement | null>,
): CSSProperties | undefined {
  const swatches = useArtworkSwatches(useCoverColorSample(thumbnailUrl));
  const cover = swatches?.accent ?? swatches?.base ?? null;
  const shown = useRef("");
  const [style, setStyle] = useState<CSSProperties>();

  const read = useCallback(() => {
    if (!panelRef.current) return;
    const [panel, ink, primary] = resolveCssColors(PANEL_COLORS, {}, panelRef.current).map(parseComputedColor);
    const seed = cover ?? primary;
    if (!panel || !ink || !seed) return;
    const next = nowPlayingRowStyle(nowPlayingRowColors(seed, panel, ink));
    const key = JSON.stringify(next);
    if (key === shown.current) return;
    shown.current = key;
    setStyle(next);
  }, [cover, panelRef]);

  // On every render, since the music player recolours its panel by rendering it again.
  useLayoutEffect(read);

  // A theme change is written to the root after this has rendered.
  useEffect(() => {
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme", "data-theme-variant"] });
    return () => observer.disconnect();
  }, [read]);

  return style;
}
