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
 * Whether a frame can stand in for the card's image. Shorts, live and upcoming videos, files on
 * this computer and channels keep their own, since YouTube has no frame for them.
 */
export function canShowFrame(video: CardThumbnailVideo): boolean {
  return !video.isShort && !video.isLive && !video.isUpcoming && !video.isLocalFile && !video.isChannel;
}

/**
 * The card's image. With `framesOnly` ("DeArrow thumbnails only", or a frame picked under Video
 * thumbnails) the uploader's thumbnail is never asked for: the card waits for DeArrow's answer,
 * then shows DeArrow's image or YouTube's own frame. Same rule as Flow for Android's
 * `CardThumbnailPolicy`.
 */
export function cardThumbnail(
  video: CardThumbnailVideo,
  dearrow: DeArrowThumbnail,
  answered: boolean,
  framesOnly: boolean,
): CardThumbnail {
  const framed = framesOnly && canShowFrame(video);
  if (framed && !answered) return { url: null, youTubeFrames: true, hold: true };
  return { url: dearrow.url, youTubeFrames: framed || dearrow.youTubeFrames, hold: false };
}
