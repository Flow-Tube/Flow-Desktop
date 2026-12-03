import { MIN_COVERAGE, screenPixelRatio } from "../thumbnailTiers";

/** The widths TMDB serves posters at, smallest first. */
const POSTER_WIDTHS = [92, 154, 185, 342, 500, 780] as const;
/** About the widest a poster card is drawn in a shelf or grid. */
export const POSTER_CARD_WIDTH = 180;
/** Above this many device pixels across, a hero asks for TMDB's original backdrop instead of w1280. */
const LARGE_BACKDROP_PX = 1600;

const SIZED = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+(\/.+)$/;

/**
 * A TMDB poster at the smallest width that covers `cssWidth` CSS px on this screen, the way
 * YouTube cards pick a thumbnail tier: a 1× screen gets w185 where a Retina one needs w342.
 * Any other URL (AniList, an original-size file, a local file) comes back unchanged.
 */
export function posterAtWidth(url: string | null, cssWidth = POSTER_CARD_WIDTH, pixelRatio = screenPixelRatio()): string | null {
  const match = url?.match(SIZED);
  if (!match) return url;
  const needed = cssWidth * pixelRatio * MIN_COVERAGE;
  const width = POSTER_WIDTHS.find((w) => w >= needed) ?? POSTER_WIDTHS[POSTER_WIDTHS.length - 1];
  return `${match[1]}w${width}${match[2]}`;
}

/** Whether a window-wide hero needs the original backdrop; w1280 covers it otherwise. */
export function wantsLargeBackdrop(width = window.innerWidth, pixelRatio = screenPixelRatio()): boolean {
  return width * pixelRatio > LARGE_BACKDROP_PX;
}
