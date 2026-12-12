/** The names YouTube puts next to a resolution, plus 8K, which its menu leaves at 4K. */
export type QualityTier = "8K" | "4K" | "HD";

/** YouTube's name for a resolution (its shorter side): none below 1080p. */
export function qualityTier(height: number | null | undefined): QualityTier | null {
  if (!height) return null;
  if (height >= 4320) return "8K";
  if (height >= 2160) return "4K";
  if (height >= 1080) return "HD";
  return null;
}

/**
 * The resolution a stream is known by: YouTube's label ("1440p60 HDR") already names the shorter
 * side, so a portrait 1080x1920 Short is 1080p. The size is the fallback for a label without one.
 */
export function variantHeight(variant: {
  qualityLabel?: string | null;
  width?: number | null;
  height?: number | null;
}): number | null {
  const labelled = /(\d{3,4})p/i.exec(variant.qualityLabel ?? "");
  if (labelled) return Number(labelled[1]);
  if (variant.width && variant.height) return Math.min(variant.width, variant.height);
  return variant.height ?? null;
}
