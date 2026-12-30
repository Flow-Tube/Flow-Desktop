import type { RydData } from "./api/foss";
import { formatCount } from "./utils";

/**
 * The like count to show, or null when there is none to show. Return YouTube Dislike answers 0 for
 * a video whose uploader hid the likes, so its 0 counts only when YouTube gives a count too (#1191).
 */
export function likeCountLabel(ryd: Pick<RydData, "likes"> | null | undefined, youtubeCount: string | null | undefined): string | null {
  if (ryd && ryd.likes > 0) return formatCount(ryd.likes);
  return formatCount(youtubeCount) || null;
}
