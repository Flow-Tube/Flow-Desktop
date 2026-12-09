import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import { useUiStore } from "../store/useUiStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { resolveStreamInfo } from "./streamResolution";
import type { StreamVariant } from "../types/video";

/**
 * SPIKE: plays the current video in a native AVPlayer (src-tauri/src/ios_player.rs) to find out whether
 * swiping up to leave the app then floats it by itself, which a web `<video>` cannot do.
 *
 * It adds one small button over the page (bottom right, only while a video is open). The button is plain
 * DOM made here, so no React file is patched. To drop the spike, remove the `import "./nativePlayer";`
 * line from nativePip.ts.
 *
 * Only a muxed H.264 stream plays (AVPlayer cannot read VP9 or AV1 from YouTube's WebM, and the
 * separate audio of an adaptive stream would need a composition, which is a later step).
 */
const ON_IOS = (() => {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
})();

const BUTTON_ID = "flow-native-player-spike";
const IDLE_LABEL = "Native player (test)";

let active = false;
let busy = false;
let button: HTMLButtonElement | null = null;

const COVER_ID = "flow-native-player-cover";

/**
 * The page's own player sits right under the native one. When the native picture goes blank for the
 * hand-over to the floating window, that player (poster, loader, controls) showed through as a flash.
 * While the native player is open it is painted black instead, and everything in it is hidden.
 */
function setCover(on: boolean) {
  const existing = document.getElementById(COVER_ID);
  if (!on) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const style = document.createElement("style");
  style.id = COVER_ID;
  style.textContent =
    "#flow-player-root{background:#000 !important}" +
    "#flow-player-root > *{visibility:hidden !important}";
  document.head.appendChild(style);
}

function webVideo(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>("#flow-player-root video");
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

async function openNative() {
  const videoId = usePlayerStore.getState().currentVideo?.id;
  if (!videoId) {
    toastError("Native player: no video is open.");
    return;
  }
  const info = await resolveStreamInfo(videoId);
  const variant = pickNativeVariant(info.variants ?? []);
  if (!variant) {
    toastError(`Native player: no muxed H.264 stream. Streams: ${describeVariants(info.variants ?? [])}`);
    return;
  }
  const video = webVideo();
  const start = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
  // The page's own video must not keep playing under the native one.
  video?.pause();
  await invoke("native_player_open", { url: variant.localUrl, start });
  active = true;
  setCover(true);
  setLabel(`Native ${variant.qualityLabel}: starting`);
}

async function closeNative() {
  const seconds = await invoke<number>("native_player_close");
  active = false;
  setCover(false);
  const video = webVideo();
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
  const wanted = active || (document.visibilityState === "visible" && webVideo() !== null);
  shown.style.display = wanted ? "block" : "none";
  if (!active || busy) return;
  try {
    const line = await invoke<string>("native_player_status");
    if (line === "closed") {
      // The native side lost it (taken down by something else): back to idle.
      active = false;
      setCover(false);
      setLabel(IDLE_LABEL);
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
