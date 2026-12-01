import { platform } from "@tauri-apps/plugin-os";

/**
 * iOS's own Picture in Picture, driven through WebKit's presentation modes. The system provides the
 * floating window, its play/pause and skip buttons and its return-to-app button, so the app builds
 * no window of its own: it only hands the `<video>` over and learns when it comes back.
 *
 * iOS does not offer the standard `requestPictureInPicture()` and does not send the standard
 * `enterpictureinpicture` events; it has `webkitSetPresentationMode("picture-in-picture")` and
 * `webkitpresentationmodechanged`. WebKit only starts it from a user gesture, so these have to be
 * called from the tap that asked for it.
 */
const ON_IOS = (() => {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
})();

const PICTURE_IN_PICTURE = "picture-in-picture";

type PresentationVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};

/** Whether this runtime can hand a video to iOS's Picture in Picture at all. */
export function nativePipAvailable(): boolean {
  return (
    ON_IOS && typeof HTMLVideoElement !== "undefined" && "webkitSetPresentationMode" in HTMLVideoElement.prototype
  );
}

/** Whether the video is in the floating window now. */
export function nativePipActive(video: HTMLVideoElement): boolean {
  return (video as PresentationVideo).webkitPresentationMode === PICTURE_IN_PICTURE;
}

/**
 * Sends the video to Picture in Picture, or back into the page if it is there already. Returns what
 * it did, or null when it did nothing (not iOS, or WebKit says this video cannot go: an audio-only
 * stream, or one that has not loaded yet), so the caller can fall back to something else.
 */
export function toggleNativePip(video: HTMLVideoElement): "entered" | "exited" | null {
  if (!nativePipAvailable()) return null;
  const target = video as PresentationVideo;
  try {
    if (target.webkitPresentationMode === PICTURE_IN_PICTURE) {
      target.webkitSetPresentationMode?.("inline");
      return "exited";
    }
    if (target.webkitSupportsPresentationMode && !target.webkitSupportsPresentationMode(PICTURE_IN_PICTURE)) {
      return null;
    }
    target.webkitSetPresentationMode?.(PICTURE_IN_PICTURE);
    return "entered";
  } catch {
    return null;
  }
}

/** Brings the video back from the floating window into the page. */
export function exitNativePip(video: HTMLVideoElement) {
  try {
    (video as PresentationVideo).webkitSetPresentationMode?.("inline");
  } catch {
    // Already back, or never left.
  }
}
