import type { DeArrowThumbnail } from "../../lib/api/foss";

export interface CardThumbnailVideo {
  isShort?: boolean | null;
  isLive?: boolean | null;
  isUpcoming?: boolean | null;
  isLocalFile?: boolean;
  isChannel?: boolean;
}

/** What a card's thumbnail loads. A null `url` with `hold` keeps the empty box until DeArrow answers. */
export interface CardThumbnail {
  url: string | null;
  youTubeFrames: boolean;
  hold: boolean;
}

/**
 * The card's image under DeArrow. With "DeArrow thumbnails only" the uploader's thumbnail is never
 * asked for: the card waits for DeArrow's answer, then shows DeArrow's image or YouTube's own frame.
 * Shorts, live and upcoming videos, files on this computer and channels keep their own image,
 * since YouTube has no frame for them. Same rule as Flow for Android's `CardThumbnailPolicy`.
 */
export function cardThumbnail(
  video: CardThumbnailVideo,
  dearrow: DeArrowThumbnail,
  answered: boolean,
  thumbnailsOnly: boolean,
): CardThumbnail {
  const framesOnly =
    thumbnailsOnly && !video.isShort && !video.isLive && !video.isUpcoming && !video.isLocalFile && !video.isChannel;
  if (framesOnly && !answered) return { url: null, youTubeFrames: true, hold: true };
  return { url: dearrow.url, youTubeFrames: framesOnly || dearrow.youTubeFrames, hold: false };
}
