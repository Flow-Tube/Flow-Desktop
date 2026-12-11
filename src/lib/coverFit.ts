/** Covers narrower than this are shown whole instead of cropped to the card's 16:9 box. */
const WIDE_COVER_RATIO = 1.5;

export type CoverFit = "cover" | "contain";

/**
 * How a playlist card draws its cover. A YouTube video frame fills the box, which also trims the
 * black bars of the 4:3 sizes. Square art, such as a YouTube Music station or an album, is shown
 * whole, as YouTube does, so its title and label aren't cut off (#929).
 */
export function coverFit(width: number, height: number, isVideoFrame: boolean): CoverFit {
  if (isVideoFrame || width <= 0 || height <= 0) return "cover";
  return width / height < WIDE_COVER_RATIO ? "contain" : "cover";
}
