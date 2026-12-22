import type { StreamVariant } from "../types/video";

/**
 * The quality the person picked in the player's menu, for the native player (nativePlayer.ts), which
 * then plays exactly that stream: this resolution in this codec. The menu feeds it through
 * useVideoStream's quality choice (ios-player-hls.py adds the call).
 */
type Choice = { videoId: string; variant: StreamVariant | null };

let choice: Choice | null = null;
const listeners = new Set<(choice: Choice) => void>();

/** `variant` is null for Auto. */
export function chooseNativeQuality(videoId: string, variant: StreamVariant | null) {
  choice = { videoId, variant };
  for (const listener of listeners) listener(choice);
}

/** The pick for `videoId`: a stream, null for Auto, or undefined when nothing was picked for it. */
export function nativeQualityChoice(videoId: string): StreamVariant | null | undefined {
  return choice?.videoId === videoId ? choice.variant : undefined;
}

export function onNativeQualityChoice(listener: (choice: Choice) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The longest side, in pixels, a picture of `height` may have: a wide frame of that height, which a tall
 * one of the same quality also fits. Rounded up, as 480p is 854 wide. 0 means any size.
 */
export function maxSizeForHeight(height: number | null): number {
  return height && height > 0 ? Math.ceil((height * 16) / 9) : 0;
}

/** The height a quality setting such as "1080p" names, or null for "Auto" and anything unreadable. */
export function heightOfQualitySetting(setting: string | undefined): number | null {
  const match = /^(\d{3,4})p/i.exec(setting ?? "");
  return match ? Number(match[1]) : null;
}
