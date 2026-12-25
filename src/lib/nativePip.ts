import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import { useUiStore } from "../store/useUiStore";
// The native AVPlayer that takes over playback on iOS (nativePlayer.ts).
import { toggleNativePlayerPip } from "./nativePlayer";
import { getString } from "./i18n/index";
import { isNativePlayerActive } from "./nativeVideoFacade";

/** Hands a line to `window.__flowPipDebug` when a tester has set one (from the web inspector); otherwise nothing. */
export function dbg(message: string) {
  (window as unknown as { __flowPipDebug?: (text: string) => void }).__flowPipDebug?.(message);
}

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
/** WebKit starts the window asynchronously; if the mode has not changed by then, it refused. */
const START_CONFIRM_MS = 1500;

type PresentationVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};

// WebKit offers PiP for a web view's video only while the app's audio session is "playback" (and the
// app declares the audio background mode). Nothing else here sets it up, so it is set once, here, as
// soon as the player code is loaded; the session is not activated, so other apps' audio is not cut.
if (ON_IOS) {
  invoke("configure_audio_session").catch(() => {
    // Only iOS builds carry this command.
  });
}

/** True on iOS, where the PiP button belongs whether or not WebKit will accept a given video. */
export function nativePipPlatform(): boolean {
  return ON_IOS;
}

/** Whether this web view has WebKit's presentation-mode API at all. */
export function nativePipAvailable(): boolean {
  return (
    ON_IOS && typeof HTMLVideoElement !== "undefined" && "webkitSetPresentationMode" in HTMLVideoElement.prototype
  );
}

/** Whether the video is in the floating window now. */
export function nativePipActive(video: HTMLVideoElement): boolean {
  return (video as PresentationVideo).webkitPresentationMode === PICTURE_IN_PICTURE;
}

/** The facts that decide whether WebKit accepts the video, as one short line to show when it does not. */
export function nativePipDiagnosis(video: HTMLVideoElement): string {
  const target = video as PresentationVideo & { disablePictureInPicture?: boolean };
  let supports: string;
  try {
    supports =
      typeof target.webkitSupportsPresentationMode === "function"
        ? String(target.webkitSupportsPresentationMode(PICTURE_IN_PICTURE))
        : "n/a";
  } catch {
    supports = "error";
  }
  return [
    `api=${typeof target.webkitSetPresentationMode === "function"}`,
    `supports=${supports}`,
    `mode=${target.webkitPresentationMode ?? "n/a"}`,
    `ready=${target.readyState}`,
    `size=${target.videoWidth}x${target.videoHeight}`,
    `paused=${target.paused}`,
    `disabled=${Boolean(target.disablePictureInPicture)}`,
  ].join(" ");
}

export type NativePipResult = { ok: true; action: "entered" | "exited" | "asked" } | { ok: false; reason: string };

function sayPipFailed() {
  useUiStore.getState().showToast({ variant: "error", message: getString("ios_pip_failed") });
}

/**
 * Sends the video to Picture in Picture, or back into the page if it is there already. When it cannot,
 * it says why, so the caller can show that rather than doing nothing.
 */
export function toggleNativePip(video: HTMLVideoElement): NativePipResult {
  // The page's video is only a stand-in while the native player is open, which says by itself when it can't.
  if (isNativePlayerActive()) {
    void toggleNativePlayerPip(sayPipFailed).then((asked) => asked || sayPipFailed());
    return { ok: true, action: "asked" };
  }
  if (!nativePipAvailable()) return { ok: false, reason: `no presentation-mode API (${nativePipDiagnosis(video)})` };
  const target = video as PresentationVideo;
  try {
    if (target.webkitPresentationMode === PICTURE_IN_PICTURE) {
      target.webkitSetPresentationMode?.("inline");
      return { ok: true, action: "exited" };
    }
    if (target.webkitSupportsPresentationMode && !target.webkitSupportsPresentationMode(PICTURE_IN_PICTURE)) {
      return { ok: false, reason: `WebKit says this video cannot (${nativePipDiagnosis(video)})` };
    }
    target.webkitSetPresentationMode?.(PICTURE_IN_PICTURE);
    return { ok: true, action: "entered" };
  } catch (error) {
    return { ok: false, reason: `${String(error)} (${nativePipDiagnosis(video)})` };
  }
}

/**
 * Calls `onFailed` with the diagnosis if the window has not appeared a moment after it was asked for.
 * WebKit can accept the request and then refuse it, silently, for a reason (a user gesture it did
 * not recognise, an audio session that is not "playback") that only shows up as the mode not changing.
 */
export function watchNativePipStart(video: HTMLVideoElement, onFailed: (diagnosis: string) => void) {
  window.setTimeout(() => {
    if (!nativePipActive(video)) onFailed(nativePipDiagnosis(video));
  }, START_CONFIRM_MS);
}

/** Brings the video back from the floating window into the page. */
export function exitNativePip(video: HTMLVideoElement) {
  try {
    (video as PresentationVideo).webkitSetPresentationMode?.("inline");
  } catch {
    // Already back, or never left.
  }
}

/** Sends the video to Picture in Picture, never back: for callers that must not toggle. */
export function enterNativePip(video: HTMLVideoElement): NativePipResult {
  if (nativePipActive(video)) return { ok: true, action: "entered" };
  return toggleNativePip(video);
}

// ---- Picture in Picture when the app is left ------------------------------------------------------
//
// Swiping up to the Home Screen starts PiP by itself only for native fullscreen video, and this app's
// fullscreen is a layout of its own. So the app side (ios_chrome.rs) runs `window.__flowAutoPip` the
// moment the app is about to leave the foreground, while PiP can still be started, and the handler
// below starts it for the video that is playing. WebKit only starts PiP from a user gesture; script the
// app runs through the web view is treated as one, which this relies on, and when it does not hold,
// the next time the app is opened says so rather than leaving a swipe that silently did nothing.

/** The active video in the regular player or Shorts player. */
export function playerVideo(): HTMLVideoElement | null {
  return (
    document.querySelector<HTMLVideoElement>("#flow-player-root video") ??
    document.querySelector<HTMLVideoElement>("[data-short-player-root] video")
  );
}

type AutoPipAttempt = { at: number; diagnosis: string; entered: boolean };
let lastAutoPipAttempt: AutoPipAttempt | null = null;
/** Whether the app really went to the background since the last attempt, not just paused for Control Center. */
let leftForBackground = false;
/**
 * Set only by the resign attempt that is under way. Without it, an attempt left over from an earlier
 * Control Center peek (lastAutoPipAttempt is only cleared when the page becomes visible again, which a peek
 * never does) made the next "app is active" close a window that the button had opened on purpose.
 */
let exitWhenActive = false;
/** The app is being left right now (it resigned and has not become active again). */
let resigning = false;
/** When leaving the app last asked for PiP, and how many times it has been asked again since. */
let pipAskedAt = 0;
let pipRetries = 0;
const PIP_RETRY_WINDOW_MS = 2500;
const PIP_MAX_RETRIES = 3;
/** When to look again after leaving the app asked, within the second WebKit still counts a timer as the gesture. */
const LEAVE_REASK_AT_MS = [150, 450, 900];

/**
 * Asks for PiP again while the app is still being left and the window is not up: iOS takes the app away
 * within a fraction of a second, and when that comes before the window has opened, nothing floats.
 */
function askAgainWhileLeaving(video: HTMLVideoElement, when: string) {
  // The native player floats by itself, and asking it would toggle it back.
  if (!resigning || isNativePlayerActive() || nativePipActive(video) || video.paused || video.ended) return;
  if (Date.now() - pipAskedAt > PIP_RETRY_WINDOW_MS || pipRetries >= PIP_MAX_RETRIES) return;
  pipRetries += 1;
  const result = enterNativePip(video);
  dbg(`  ask again ${when} (#${pipRetries}) ok=${result.ok} ${result.ok ? "" : result.reason}`);
}

function autoPipOnLeave() {
  dbg(`LIFECYCLE willResignActive -> autoPipOnLeave native=${isNativePlayerActive()}`);
  if (isNativePlayerActive()) return;
  resigning = true;
  exitWhenActive = false;
  const video = playerVideo();
  dbg(
    video
      ? `  video paused=${video.paused} ended=${video.ended} ready=${video.readyState} mode=${(video as PresentationVideo).webkitPresentationMode}`
      : "  no video",
  );
  // Only for a video that is playing and showing, and not one that is already floating.
  if (!video || video.paused || video.ended || video.readyState < 2 || nativePipActive(video)) return;
  const attempt: AutoPipAttempt = { at: Date.now(), diagnosis: "", entered: false };
  dbg("  resign path asks for PiP");
  lastAutoPipAttempt = attempt;
  leftForBackground = false;
  exitWhenActive = true;
  video.addEventListener(
    "webkitpresentationmodechanged",
    () => {
      if (nativePipActive(video)) attempt.entered = true;
    },
    { once: false },
  );
  pipAskedAt = Date.now();
  pipRetries = 0;
  const result = enterNativePip(video);
  attempt.diagnosis = result.ok ? nativePipDiagnosis(video) : result.reason;
  dbg(`  resign result ok=${result.ok} ${result.ok ? "" : result.reason}`);
  for (const delay of LEAVE_REASK_AT_MS) {
    window.setTimeout(() => askAgainWhileLeaving(video, `+${delay}ms`), delay);
  }
}

/**
 * Control Center and the notification shade also make the app resign, and starting PiP for those
 * would leave a floating window over an app that was never left. When the app is active again
 * without having gone to the background, the window is sent back into the page.
 */
function autoPipOnActive() {
  dbg(`LIFECYCLE didBecomeActive exitWhenActive=${exitWhenActive} leftForBackground=${leftForBackground}`);
  resigning = false;
  const video = playerVideo();
  if (exitWhenActive && video && !leftForBackground && nativePipActive(video)) exitNativePip(video);
  exitWhenActive = false;
  leftForBackground = false;
}

if (ON_IOS) {
  const hooks = window as unknown as {
    __flowAutoPip?: () => void;
    __flowAutoPipBackground?: () => void;
    __flowAutoPipActive?: () => void;
  };
  hooks.__flowAutoPip = autoPipOnLeave;
  hooks.__flowAutoPipBackground = () => {
    dbg("LIFECYCLE didEnterBackground");
    leftForBackground = true;
    const video = playerVideo();
    if (video) askAgainWhileLeaving(video, "in background");
  };
  hooks.__flowAutoPipActive = autoPipOnActive;
  document.addEventListener(
    "webkitpresentationmodechanged",
    (event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement) || nativePipActive(video)) return;
      window.setTimeout(() => askAgainWhileLeaving(video, "after falling back"), 0);
    },
    true,
  );
  invoke("register_auto_pip").catch(() => {
    // Only iOS builds carry this command.
  });
  // When the app is opened again, say so if the last swipe away was meant to start PiP and did not.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const attempt = lastAutoPipAttempt;
    lastAutoPipAttempt = null;
    if (!attempt || attempt.entered || Date.now() - attempt.at > 10 * 60 * 1000) return;
    useUiStore.getState().showToast({
      variant: "error",
      message: `Picture in picture did not start when leaving the app: ${attempt.diagnosis}`,
      durationMs: 15000,
    });
  });
}

// ---- Picture in Picture asked for by the system -----------------------------------------------------

if (ON_IOS) {
  // Some WebKit versions can start PiP themselves when the app is left, by calling this action. Harmless where
  // it is unknown: registering it throws there.
  try {
    navigator.mediaSession.setActionHandler("enterpictureinpicture" as unknown as MediaSessionAction, () => {
      const video = playerVideo();
      if (!video || isNativePlayerActive() || video.paused || video.ended || video.readyState < 2) return;
      enterNativePip(video);
    });
  } catch {
    // Not supported on this WebKit.
  }
}
