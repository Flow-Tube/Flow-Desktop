/** Below this many votes a rating is one or two opinions: the grid draws it as uncertain. */
export const FEW_VOTES = 10;

/**
 * The fill and text for a rating cell, from deep green (9 and up) to red (under 6). These are the
 * theme-fixed status colours, so the text on them is fixed too.
 */
export function ratingTone(rating: number): string {
  if (rating >= 9) return "bg-chrome-emerald-800 text-chrome-white";
  if (rating >= 8.5) return "bg-chrome-emerald-500 text-chrome-black";
  if (rating >= 8) return "bg-chrome-green-400 text-chrome-black";
  if (rating >= 7) return "bg-chrome-amber-400 text-chrome-black";
  if (rating >= 6) return "bg-chrome-red-300 text-chrome-black";
  return "bg-chrome-red-600 text-chrome-white";
}

/** The legend's steps, highest first, with the lowest rating each one starts at. */
export const RATING_STEPS = [9, 8.5, 8, 7, 6, 0] as const;

/** One decimal, as TMDB rounds its averages. */
export function formatRating(rating: number): string {
  return (Math.round(rating * 10) / 10).toFixed(1);
}
