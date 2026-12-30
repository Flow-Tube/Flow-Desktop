/**
 * The i.ytimg sizes a card can draw, smallest first, with the usable 16:9 width of each.
 * hqdefault and sddefault are 4:3 files with bars, which a cropped 16:9 card never shows.
 */
export const THUMBNAIL_TIERS = [
  { name: "mqdefault", frame: "mq", width: 320 },
  { name: "hqdefault", frame: "hq", width: 480 },
  { name: "sddefault", frame: "sd", width: 640 },
  { name: "hq720", frame: "maxres", width: 1280 },
] as const;

export type ThumbnailTier = (typeof THUMBNAIL_TIERS)[number];

const [MQ, HQ, , HQ720] = THUMBNAIL_TIERS;
const MQ_HEIGHT = 180;

// A tier slightly narrower than the card is upscaled by too little to see, and saves a whole step.
export const MIN_COVERAGE = 0.9;

export function screenPixelRatio(): number {
  return typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
}

/**
 * The smallest tier at least 90% as wide as a card drawn `cssWidth` CSS px wide on this screen.
 * An unknown width starts a HiDPI screen on hq720 and a 1× screen on hqdefault.
 */
export function pickThumbnailTier(cssWidth: number | undefined, pixelRatio = screenPixelRatio()): ThumbnailTier {
  if (!cssWidth || cssWidth <= 0) return pixelRatio > 1 ? HQ720 : HQ;
  const needed = cssWidth * pixelRatio * MIN_COVERAGE;
  return THUMBNAIL_TIERS.find((tier) => tier.width >= needed) ?? HQ720;
}

/**
 * The files to try for a video's thumbnail at `tier`, ending on hqdefault, which every video has.
 * Each is asked for as WebP first, smaller for most videos, then as JPEG for uploads with no WebP copy.
 */
export function thumbnailSources(videoId: string, tier: ThumbnailTier): string[] {
  return webpThenJpeg(videoId, [tier.name, HQ.name]);
}

function webpThenJpeg(videoId: string, names: readonly string[]): string[] {
  return [...new Set(names)].flatMap((name) => [
    `https://i.ytimg.com/vi_webp/${videoId}/${name}.webp`,
    `https://i.ytimg.com/vi/${videoId}/${name}.jpg`,
  ]);
}

/**
 * The files for a video's poster in the player, best first. The player grows from a mini player
 * to full screen without reloading its poster, so it starts from the largest file, 1280 wide for
 * almost every video. hqdefault comes last: every video has it.
 */
export function posterSources(videoId: string): string[] {
  return webpThenJpeg(videoId, ["maxresdefault", HQ720.name, "sddefault", HQ.name]);
}

/** The frames YouTube keeps of every video, a quarter, half and three quarters of the way in. */
export type FramePosition = "start" | "middle" | "end";

const FRAME_NUMBERS: Record<FramePosition, number> = { start: 1, middle: 2, end: 3 };

/**
 * YouTube's automatic frame from `position` in the video, from `tier` down to hq, for a card that
 * wants a frame rather than the uploader's thumbnail. hqdefault comes last: live and upcoming
 * videos have no frames yet.
 */
export function frameSources(videoId: string, tier: ThumbnailTier, position: FramePosition = "middle"): string[] {
  const file = (each: ThumbnailTier) => `${each.frame}${FRAME_NUMBERS[position]}`;
  const down = THUMBNAIL_TIERS.filter((each) => each.width >= HQ.width && each.width <= tier.width).reverse();
  return webpThenJpeg(videoId, [file(tier), ...down.map(file), file(HQ), HQ.name]);
}

/** The files for the player's poster when cards show a frame from `position`, largest first. */
export function posterFrameSources(videoId: string, position: FramePosition): string[] {
  return frameSources(videoId, HQ720, position);
}

/**
 * A small copy of a video's thumbnail to read its colour from. The WebP files carry no CORS
 * header, so a canvas can't read the one the card shows; the JPEG tiers can be read.
 */
export function thumbnailColorSample(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

/**
 * The file for a square crop `sizePx` on a side. hqdefault and sddefault pad the frame with bars a
 * square crop would show, so only mqdefault or hq720 fit.
 */
export function squareCropTier(sizePx: number): ThumbnailTier {
  return MQ_HEIGHT >= sizePx * MIN_COVERAGE ? MQ : HQ720;
}

const IMAGE_SIZE_STEPS = [128, 192, 256, 384, 512, 768, 1024, 1536, 2048];

/**
 * The pixel size to ask Google's image CDN for, for an image drawn `cssPx` wide on this screen.
 * It rounds up to a step, so cards of nearly the same size share one URL and one cache entry.
 */
export function imageSizeStep(cssPx: number, pixelRatio = screenPixelRatio()): number {
  const needed = cssPx * Math.max(1, pixelRatio);
  return IMAGE_SIZE_STEPS.find((step) => step >= needed) ?? IMAGE_SIZE_STEPS[IMAGE_SIZE_STEPS.length - 1]!;
}
