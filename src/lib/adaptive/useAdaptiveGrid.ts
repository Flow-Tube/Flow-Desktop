import { useMemo } from "react";
import { useAdaptiveContentWidth } from "./useWindowSizeClass";
import { FEED_MAX_AUTO_COLUMNS, feedGridLayoutFor } from "./windowSizeClass";

/** The CSS variables `.flow-grid` reads, as Flow for Android's feed grid would size them. */
export interface AdaptiveGridVars {
  columns: number;
  cardMin: string;
  gap: string;
  /** Side padding of the grid itself; each card's own inset brings thumbnails to the page margin. */
  padding: string;
}

/** Extra columns for square and portrait cards (shorts, albums, artists), as on desktop. */
const DENSE_COLUMN_OFFSET = 2;

/**
 * Pure grid variable calculation for an adaptive content width. `maxColumns` is a ceiling (0 means
 * automatic, capped at `FEED_MAX_AUTO_COLUMNS`): narrow windows always step down to fewer columns
 * (one video column on compact phones) rather than squishing cards.
 */
export function adaptiveGridVarsFor(width: number, maxColumns: number, density: "video" | "dense"): AdaptiveGridVars {
  const maxAutoColumns = maxColumns > 0 ? maxColumns : FEED_MAX_AUTO_COLUMNS;
  const layout = feedGridLayoutFor(width, { maxAutoColumns });
  const columns = density === "dense" ? layout.columns + DENSE_COLUMN_OFFSET : layout.columns;
  // The column count is exact here, so the per-card minimum that sheds columns stays out of the way.
  // Cards carry their own side inset, so the columns touch and the inset makes the gap.
  return { columns, cardMin: "1px", gap: "0px", padding: `${layout.contentPadding}px` };
}

/**
 * `null` where the adaptive layouts are off. `maxColumns` is the ceiling the user chose in Settings,
 * or 0 for "automatic": one column on a phone, two on a medium window, up to `maxColumns` on tablets.
 */
export function useAdaptiveGridVars(maxColumns: number, density: "video" | "dense"): AdaptiveGridVars | null {
  const width = useAdaptiveContentWidth();
  return useMemo(() => {
    if (width === null) return null;
    return adaptiveGridVarsFor(width, maxColumns, density);
  }, [width, maxColumns, density]);
}
