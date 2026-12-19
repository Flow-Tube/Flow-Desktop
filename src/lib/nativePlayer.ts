import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import { useUiStore } from "../store/useUiStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { playerVideo } from "./nativePip";
import { attachFacade, detachFacade, snapshotSettings } from "./nativeVideoFacade";
import { resolveStreamInfo } from "./streamResolution";
import type { StreamVariant } from "../types/video";

/**
 * The native player (src-tauri/src/ios_player.rs): the picture of the current video is drawn by a native
 * AVPlayer BEHIND the web view, which is made see-through where the player is, so that a swipe up out of
 * the app floats the video by itself, as a web `<video>` cannot. The page's own controls, gestures and
 * subtitles stay on top and drive it through a stand-in for the `<video>` element (nativeVideoFacade.ts).
 *
 * For now a small button, bottom right while a video is open, starts and stops it. To drop it, remove the
 * `import "./nativePlayer";` line from nativePip.ts.
 *
 * Only a muxed H.264 stream plays (AVPlayer cannot read VP9 or AV1 from YouTube's WebM, and the separate
 * audio of an adaptive stream would need a composition, which comes later).
 */
const ON_IOS = (() => {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
})();

const BUTTON_ID = "flow-native-player-spike";
const STYLE_ID = "flow-native-player-hole";
const HOLE_ATTR = "data-flow-native-hole";
const IDLE_LABEL = "Native player (test)";
/** Frames the player may be missing from the page before the native one is closed (about 0.7 s). */
const MISSING_FRAMES = 40;

type Frame = { x: number; y: number; width: number; height: number; radius: number };

let active = false;
let busy = false;
let button: HTMLButtonElement | null = null;
let openedVideoId: string | null = null;
let lastFrameKey = "";
let missingFrames = 0;
let frameCount = 0;

function playerRoot(): HTMLElement | null {
  return document.getElementById("flow-player-root");
}

function playerContent(): HTMLElement | null {
  return playerRoot()?.querySelector<HTMLElement>("[data-player-content]") ?? null;
}

function toastError(message: string) {
  useUiStore.getState().showToast({ variant: "error", message, durationMs: 15000 });
}

/** A muxed (video and audio in one file) H.264 MP4, the tallest there is. */
function pickNativeVariant(variants: StreamVariant[]): StreamVariant | null {
  const playable = variants.filter(
    (variant) =>
      variant.isPlayable &&
      variant.hasAudio &&
      !variant.isVideoOnly &&
      !!variant.localUrl &&
      /mp4/i.test(variant.mimeType ?? "") &&
      /avc1/i.test(variant.mimeType ?? ""),
  );
  playable.sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
  return playable[0] ?? null;
}

function describeVariants(variants: StreamVariant[]): string {
  return variants
    .slice(0, 6)
    .map((variant) => `${variant.qualityLabel} ${variant.mimeType ?? "?"} audio=${variant.hasAudio}`)
    .join(" | ");
}

function isClear(color: string): boolean {
  return color === "transparent" || /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)$/.test(color);
}

/** The page's own background as red, green, blue from 0 to 1, for what shows around the hole. */
function pageBackdrop(): [number, number, number] {
  for (const element of [document.body, document.documentElement]) {
    const color = getComputedStyle(element).backgroundColor;
    const match = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(color);
    if (match && !isClear(color)) return [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255];
  }
  return [0, 0, 0];
}

/** Where the player is on the page. The content box is the one that clips the picture. */
function currentFrame(): Frame | null {
  const content = playerContent();
  if (!content) return null;
  const rect = content.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const radius = Number.parseFloat(getComputedStyle(content).borderTopLeftRadius) || 0;
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height, radius };
}

/**
 * Makes a hole in the page where the player is: the player's own box, and every element around it that
 * paints a background, stop painting one, so that the native picture behind the web view shows through.
 * Run again now and then, because React can swap these elements.
 */
function applyHole() {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      `[${HOLE_ATTR}]{background:transparent !important;background-image:none !important}` +
      "#flow-player-root video{opacity:0 !important}";
    document.head.appendChild(style);
  }
  const content = playerContent();
  content?.setAttribute(HOLE_ATTR, "");
  for (let element: HTMLElement | null = playerRoot(); element; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (style.backgroundImage !== "none" || !isClear(style.backgroundColor)) element.setAttribute(HOLE_ATTR, "");
  }
}

function removeHole() {
  document.getElementById(STYLE_ID)?.remove();
  for (const element of document.querySelectorAll(`[${HOLE_ATTR}]`)) element.removeAttribute(HOLE_ATTR);
}

/** Keeps the native picture where the page's player is, and closes it when the page's player goes. */
function track() {
  if (!active) return;
  frameCount += 1;
  const videoId = usePlayerStore.getState().currentVideo?.id ?? null;
  const frame = currentFrame();
  if (videoId !== openedVideoId) {
    void closeNative();
    return;
  }
  if (!frame) {
    missingFrames += 1;
    if (missingFrames > MISSING_FRAMES) {
      void closeNative();
      return;
    }
  } else {
    missingFrames = 0;
    const key = [frame.x, frame.y, frame.width, frame.height, frame.radius].map((n) => n.toFixed(1)).join(",");
    if (key !== lastFrameKey) {
      lastFrameKey = key;
      void invoke("native_player_set_frame", { frame }).catch(() => {});
    }
    if (frameCount % 15 === 0) applyHole();
  }
  window.requestAnimationFrame(track);
}

async function openNative() {
  const videoId = usePlayerStore.getState().currentVideo?.id;
  if (!videoId) {
    toastError("Native player: no video is open.");
    return;
  }
  const frame = currentFrame();
  if (!frame) {
    toastError("Native player: the player is not on screen.");
    return;
  }
  const info = await resolveStreamInfo(videoId);
  const variant = pickNativeVariant(info.variants ?? []);
  if (!variant) {
    toastError(`Native player: no muxed H.264 stream. Streams: ${describeVariants(info.variants ?? [])}`);
    return;
  }
  const video = playerVideo();
  if (!video) {
    toastError("Native player: the page's video was not found.");
    return;
  }
  const start = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  const backdrop = pageBackdrop();
  const settings = snapshotSettings(video);
  await invoke("native_player_open", { url: variant.localUrl, start, frame, backdrop, settings });
  // From here the page's video and audio elements answer for the native player, and the real ones are kept still.
  attachFacade(video, {
    time: start,
    ...settings,
    onFailed: (message) => {
      toastError(`Native player: ${message}`);
      void closeNative();
    },
    onGone: () => void closeNative(),
  });
  active = true;
  openedVideoId = videoId;
  lastFrameKey = "";
  missingFrames = 0;
  applyHole();
  setLabel(`Native ${variant.qualityLabel}: starting`);
  window.requestAnimationFrame(track);
}

async function closeNative() {
  if (!active) return;
  active = false;
  removeHole();
  openedVideoId = null;
  const lastSeen = detachFacade();
  const closedAt = await invoke<number>("native_player_close");
  const seconds = closedAt > 0 ? closedAt : lastSeen;
  const video = playerVideo();
  // Leave the page's video where the native one stopped, paused: the person decides when to go on.
  if (video && Number.isFinite(seconds) && seconds > 0) video.currentTime = seconds;
  setLabel(IDLE_LABEL);
}

function setLabel(text: string) {
  if (button) button.textContent = active ? `${text}  (tap to close)` : text;
}

function ensureButton(): HTMLButtonElement {
  if (button?.isConnected) return button;
  const created = document.createElement("button");
  created.id = BUTTON_ID;
  created.type = "button";
  created.textContent = IDLE_LABEL;
  Object.assign(created.style, {
    position: "fixed",
    right: "8px",
    bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)",
    zIndex: "2147483000",
    maxWidth: "70vw",
    padding: "8px 12px",
    borderRadius: "16px",
    border: "1px solid rgba(255,255,255,0.35)",
    background: "rgba(0,0,0,0.78)",
    color: "#fff",
    font: "12px/1.3 -apple-system, system-ui, sans-serif",
    textAlign: "left",
    display: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  created.addEventListener("click", () => {
    if (busy) return;
    busy = true;
    (active ? closeNative() : openNative())
      .catch((error) => toastError(`Native player: ${String(error)}`))
      .finally(() => {
        busy = false;
      });
  });
  document.body.appendChild(created);
  button = created;
  return created;
}

async function refresh() {
  if (!document.body) return;
  const shown = ensureButton();
  const wanted = active || (document.visibilityState === "visible" && playerVideo() !== null);
  shown.style.display = wanted ? "block" : "none";
  if (!active || busy) return;
  try {
    const line = await invoke<string>("native_player_status");
    if (line === "closed") {
      // The native side lost it (taken down by something else): back to idle.
      void closeNative();
    } else {
      setLabel(`Native: ${line}`);
    }
  } catch {
    // Try again on the next tick.
  }
}

if (ON_IOS) {
  window.setInterval(() => {
    void refresh();
  }, 1000);
}
