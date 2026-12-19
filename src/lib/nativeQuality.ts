/**
 * The quality the person picked in the player's menu, for the native player (nativePlayer.ts): AVPlayer
 * picks its own quality from the HLS playlist, and is held to at most the picked one. The menu feeds it
 * through useVideoStream's quality choice (ios-player-hls.py adds the call).
 */
type Choice = { videoId: string; height: number | null };

let choice: Choice | null = null;
const listeners = new Set<(choice: Choice) => void>();

/** `height` is null for Auto. */
export function chooseNativeQuality(videoId: string, height: number | null) {
  choice = { videoId, height };
  for (const listener of listeners) listener(choice);
}

/** The pick for `videoId`: a height, null for Auto, or undefined when nothing was picked for it. */
export function nativeQualityChoice(videoId: string): number | null | undefined {
  return choice?.videoId === videoId ? choice.height : undefined;
}

export function onNativeQualityChoice(listener: (choice: Choice) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The longest side, in pixels, a picture of `height` may have: a wide frame of that height, which a tall
 * one of the same quality also fits. 0 means any size.
 */
export function maxSizeForHeight(height: number | null): number {
  return height && height > 0 ? Math.round((height * 16) / 9) : 0;
}

/** The height a quality setting such as "1080p" names, or null for "Auto" and anything unreadable. */
export function heightOfQualitySetting(setting: string | undefined): number | null {
  const match = /^(\d{3,4})p/i.exec(setting ?? "");
  return match ? Number(match[1]) : null;
}
