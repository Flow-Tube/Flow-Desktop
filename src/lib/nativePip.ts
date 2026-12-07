import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import { useUiStore } from "../store/useUiStore";
import { usePlayerStore } from "../store/usePlayerStore";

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

// ---- On-screen log -------------------------------------------------------------------------------
//
// Picture in Picture on a swipe depends on several steps going right in a row, and from outside there is no
// telling which one did not. While this is being made to work, a small box in the top-left corner lists what
// the app saw, newest last, and fades out after a while. Set localStorage "flowPipDebug" to "0" to switch it off.
const DEBUG_PIP =
  ON_IOS &&
  (() => {
    try {
      return window.localStorage.getItem("flowPipDebug") !== "0";
    } catch {
      return true;
    }
  })();
const debugLines: string[] = [];
let debugBox: HTMLDivElement | null = null;
let debugHideTimer: number | undefined;

function dbg(line: string) {
  if (!DEBUG_PIP) return;
  const now = new Date();
  const stamp = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  debugLines.push(`${stamp} ${line}`);
  if (debugLines.length > 28) debugLines.shift();
  if (!document.body) return;
  if (!debugBox) {
    debugBox = document.createElement("div");
    debugBox.style.cssText =
      "position:fixed;left:6px;top:calc(env(safe-area-inset-top,0px) + 30px);z-index:2147483647;" +
      "pointer-events:none;font:10px/1.35 ui-monospace,Menlo,monospace;color:#9f9;background:rgba(0,0,0,.72);" +
      "padding:4px 6px;border-radius:6px;white-space:pre;max-width:78vw;overflow:hidden;max-height:70vh;";
    document.body.appendChild(debugBox);
  }
  debugBox.textContent = debugLines.join("\n");
  debugBox.style.display = "block";
  window.clearTimeout(debugHideTimer);
  debugHideTimer = window.setTimeout(() => {
    if (debugBox) debugBox.style.display = "none";
  }, 40000);
}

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

export type NativePipResult = { ok: true; action: "entered" | "exited" } | { ok: false; reason: string };

/**
 * Sends the video to Picture in Picture, or back into the page if it is there already. When it cannot,
 * it says why, so the caller can show that rather than doing nothing.
 */
export function toggleNativePip(video: HTMLVideoElement): NativePipResult {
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

/** The one video in the player. */
function playerVideo(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>("#flow-player-root video");
}

type AutoPipAttempt = { at: number; diagnosis: string; entered: boolean };
let lastAutoPipAttempt: AutoPipAttempt | null = null;
/** Whether the app really went to the background since the last attempt, not just paused for Control Center. */
let leftForBackground = false;

function autoPipOnLeave() {
  const video = playerVideo();
  // Only for a video that is playing and showing, and not one that is already floating.
  if (!video || video.paused || video.ended || video.readyState < 2 || nativePipActive(video)) return;
  const attempt: AutoPipAttempt = { at: Date.now(), diagnosis: "", entered: false };
  lastAutoPipAttempt = attempt;
  leftForBackground = false;
  video.addEventListener(
    "webkitpresentationmodechanged",
    () => {
      if (nativePipActive(video)) attempt.entered = true;
    },
    { once: false },
  );
  const result = enterNativePip(video);
  attempt.diagnosis = result.ok ? nativePipDiagnosis(video) : result.reason;
}

/**
 * Control Center and the notification shade also make the app resign, and starting PiP for those
 * would leave a floating window over an app that was never left. When the app is active again
 * without having gone to the background, the window is sent back into the page.
 */
function autoPipOnActive() {
  const video = playerVideo();
  if (lastAutoPipAttempt && video && !leftForBackground && nativePipActive(video)) exitNativePip(video);
  leftForBackground = false;
}

if (ON_IOS) {
  const hooks = window as unknown as {
    __flowAutoPip?: () => void;
    __flowAutoPipBackground?: () => void;
    __flowAutoPipActive?: () => void;
  };
  hooks.__flowAutoPip = () => {
    dbg(`app: about to resign; last touch ${touchAgo()}`);
    const before = playerVideo();
    autoPipOnLeave();
    if (before) {
      dbg(`  resign attempt: ${lastAutoPipAttempt ? "requested" : "none (nothing to float)"} -> mode=${modeOf(before)}`);
    }
  };
  hooks.__flowAutoPipBackground = () => {
    dbg("app: entered background");
    leftForBackground = true;
  };
  hooks.__flowAutoPipActive = () => {
    const video = playerVideo();
    dbg(`app: active again; mode=${video ? modeOf(video) : "n/a"}`);
    autoPipOnActive();
  };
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

// ---- Picture in Picture on the swipe away -----------------------------------------------------------
//
// WebKit starts PiP only for a real touch, never for script the app runs by itself, which rules out starting
// it from "the app is about to leave" (that signal comes from native code, and a moment too late). The one
// touch the app still sees on the way out is the first bottom-edge swipe: while a video plays, the system is
// asked to hold that swipe back (ios_chrome.rs, `set_pip_swipe_armed`), so it only shows the home indicator
// and reaches the page as an ordinary touch, with the app still in front. The page then starts PiP, exactly as
// the PiP button does; the second swipe goes home with the video floating. It asks twice, once as soon as the
// swipe has clearly begun and once when it ends, since which of the two counts as a gesture is up to WebKit.

/** How close to the bottom of the screen a swipe has to start: the home indicator's zone, wider in fullscreen. */
const SWIPE_EDGE_FULLSCREEN_PX = 44;
const SWIPE_EDGE_INLINE_PX = 24;
/** How far up it has to travel to be a swipe, and how long it may take. */
const SWIPE_BEGUN_PX = 6;
const SWIPE_MIN_TRAVEL_PX = 40;
const SWIPE_MAX_MS = 1500;

function modeOf(video: HTMLVideoElement): string {
  return (video as unknown as { webkitPresentationMode?: string }).webkitPresentationMode ?? "n/a";
}

/** Why there is nothing to float, in a few words, for the log. */
function whyNotFloatable(): string {
  const video = playerVideo();
  if (!video) return "no player video";
  return `paused=${video.paused} ended=${video.ended} ready=${video.readyState} mode=${modeOf(video)}`;
}

/** The video, if it is playing and could go to the floating window. */
function floatableVideo(): HTMLVideoElement | null {
  const video = playerVideo();
  if (!video || video.paused || video.ended || video.readyState < 2 || nativePipActive(video)) return null;
  return video;
}

let swipeArmed = false;
let armedPoll: number | undefined;
/** When the page last received any touch. A swipe the system takes over for itself never reaches the page. */
let lastTouchAt = 0;

function touchAgo(): string {
  return lastTouchAt === 0 ? "never" : `${Date.now() - lastTouchAt}ms ago`;
}

/** Keeps the native side holding back the bottom-edge swipe exactly while there is a video to float. */
function syncSwipeArmed() {
  const wanted = document.visibilityState === "visible" && floatableVideo() !== null;
  // While armed, look again now and then: a video can go away without any event reaching here.
  if (wanted && armedPoll === undefined) armedPoll = window.setInterval(syncSwipeArmed, 3000);
  if (!wanted && armedPoll !== undefined) {
    window.clearInterval(armedPoll);
    armedPoll = undefined;
  }
  if (wanted === swipeArmed) return;
  swipeArmed = wanted;
  dbg(`swipe hold-back ${wanted ? "ON" : "off"}${wanted ? "" : ` (${whyNotFloatable()})`}`);
  invoke("set_pip_swipe_armed", { armed: wanted }).catch((error) => dbg(`  native hold-back FAILED: ${String(error)}`));
}

function toastError(message: string) {
  useUiStore.getState().showToast({ variant: "error", message, durationMs: 15000 });
}

/** One try at starting PiP from a swipe; says in the log what it did. */
function trySwipePip(phase: string) {
  const video = floatableVideo();
  if (!video) {
    dbg(`${phase}: nothing to float (${whyNotFloatable()})`);
    return;
  }
  const result = enterNativePip(video);
  dbg(`${phase}: ${result.ok ? "requested" : `refused: ${result.reason}`} -> mode=${modeOf(video)}`);
  if (result.ok) window.setTimeout(() => dbg(`  ${phase}: mode after 1.5s = ${modeOf(video)}`), 1500);
  else toastError(`Picture in picture cannot start: ${result.reason}`);
}

if (ON_IOS) {
  dbg("pip log on; play a video, then swipe up from the bottom edge");
  // Media events do not bubble, but a capturing listener on the document hears them from the player's video.
  for (const type of ["play", "playing", "pause", "ended", "emptied", "loadeddata"]) {
    document.addEventListener(type, syncSwipeArmed, true);
  }
  document.addEventListener(
    "webkitpresentationmodechanged",
    (event) => {
      const target = event.target;
      if (target instanceof HTMLVideoElement) dbg(`video mode -> ${modeOf(target)}`);
      syncSwipeArmed();
    },
    true,
  );
  document.addEventListener("visibilitychange", () => {
    dbg(`page ${document.visibilityState}`);
    syncSwipeArmed();
  });

  let swipe: { x: number; y: number; at: number; begun: boolean } | null = null;
  window.addEventListener(
    "touchstart",
    (event) => {
      swipe = null;
      lastTouchAt = Date.now();
      const touch = event.touches[0];
      if (!touch || event.touches.length !== 1) return;
      const height = window.innerHeight;
      const edge = usePlayerStore.getState().isVideoFullscreen ? SWIPE_EDGE_FULLSCREEN_PX : SWIPE_EDGE_INLINE_PX;
      const inZone = touch.clientY >= height - edge;
      // Only touches near the bottom are worth a line.
      if (touch.clientY >= height - 140) {
        dbg(`touch down y=${Math.round(touch.clientY)}/${height} ${inZone ? "IN" : "out of"} zone, hold-back ${swipeArmed ? "on" : "OFF"}`);
      }
      if (swipeArmed && inZone) swipe = { x: touch.clientX, y: touch.clientY, at: Date.now(), begun: false };
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches[0];
      if (!swipe || !touch || swipe.begun || swipe.y - touch.clientY < SWIPE_BEGUN_PX) return;
      swipe.begun = true;
      trySwipePip("swipe begun");
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "touchend",
    (event) => {
      const start = swipe;
      swipe = null;
      lastTouchAt = Date.now();
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const up = start.y - touch.clientY;
      const across = Math.abs(touch.clientX - start.x);
      const ms = Date.now() - start.at;
      dbg(`touch end up=${Math.round(up)} across=${Math.round(across)} ${ms}ms`);
      if (up < SWIPE_MIN_TRAVEL_PX || across > up || ms > SWIPE_MAX_MS) return;
      // This runs inside the touch's own end event, which is what makes it a user gesture.
      trySwipePip("swipe end");
    },
    { capture: true, passive: true },
  );
  // If the system takes the swipe instead of handing it over, the touch is cancelled and no PiP can follow.
  window.addEventListener(
    "touchcancel",
    () => {
      if (swipe) dbg(`touch CANCELLED by the system (begun=${swipe.begun})`);
      swipe = null;
    },
    { capture: true, passive: true },
  );

  // Some WebKit versions can start PiP themselves when the app is left, by calling this action. Harmless where
  // it is unknown: registering it throws there.
  try {
    navigator.mediaSession.setActionHandler("enterpictureinpicture" as unknown as MediaSessionAction, () => {
      dbg("media session: enterpictureinpicture called by the system");
      const video = floatableVideo();
      if (video) enterNativePip(video);
    });
  } catch {
    dbg("media session: enterpictureinpicture not supported here");
  }
}
