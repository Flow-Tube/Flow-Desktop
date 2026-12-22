import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { dbg, playerVideo } from "./nativePip";
import { nativeAudioChoice, onNativeAudioChoice } from "./nativeAudio";
import { heightOfQualitySetting, maxSizeForHeight, nativeQualityChoice, onNativeQualityChoice } from "./nativeQuality";
import { attachFacade, detachFacade, isNativePlayerActive, realPause, snapshotSettings } from "./nativeVideoFacade";
import { SETTINGS } from "./settings/schema";
import { resolveStreamInfo } from "./streamResolution";

/**
 * The native player (src-tauri/src/ios_player.rs): on iOS the picture and sound of the current video come
 * from a native AVPlayer drawn BEHIND the web view, which is made see-through where the player is. That is
 * what lets the video float in Picture in Picture by itself when the app is left, and keep playing with the
 * screen locked, which a web `<video>` cannot. The page's own controls, gestures and subtitles stay on top
 * and drive it through a stand-in for the `<video>` element (nativeVideoFacade.ts).
 *
 * It takes over when the page's video starts playing, from YouTube's HLS playlist, live broadcasts too.
 * AVPlayer picks the quality itself, held to at most the one picked in the menu or the quality setting.
 * A video without a playlist, or one the native player fails on, stays with the page's player, which then
 * carries on from where the native one was.
 */
const ON_IOS = (() => {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
})();

const STYLE_ID = "flow-native-player-hole";
const HOLE_ATTR = "data-flow-native-hole";
const CUT_ATTR = "data-flow-native-cut";
/** Frames the player may be missing from the page before the native one is closed (about 0.7 s). */
const MISSING_FRAMES = 40;

type Frame = { x: number; y: number; width: number; height: number; radius: number };

let active = false;
let opening = false;
let openedVideoId: string | null = null;
/** A live broadcast: the two players count its time differently, so no position passes between them. */
let openedLive = false;
let lastFrameKey = "";
let missingFrames = 0;
let frameCount = 0;
/** Cached `clip-path` per cut element so unchanged cuts are never torn down and re-applied mid-scroll. */
const appliedCuts = new Map<HTMLElement, string>();
/** Videos the native player failed on: they stay with the page's player. */
const pageOnly = new Set<string>();

function playerRoot(): HTMLElement | null {
  return document.getElementById("flow-player-root");
}

function playerContent(): HTMLElement | null {
  return playerRoot()?.querySelector<HTMLElement>("[data-player-content]") ?? null;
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

function roundedHolePath(
  boxW: number,
  boxH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): string {
  const bw = Math.round(boxW * 10) / 10;
  const bh = Math.round(boxH * 10) / 10;
  const rx = Math.round(x * 10) / 10;
  const ry = Math.round(y * 10) / 10;
  const rw = Math.round(w * 10) / 10;
  const rh = Math.round(h * 10) / 10;
  const r = Math.min(Math.round(Math.max(radius, 0) * 10) / 10, rw / 2, rh / 2);
  if (r < 0.5) {
    return `path(evenodd, "M0 0H${bw}V${bh}H0Z M${rx} ${ry}h${rw}v${rh}h${-rw}Z")`;
  }
  const innerW = Math.round((rw - 2 * r) * 10) / 10;
  const innerH = Math.round((rh - 2 * r) * 10) / 10;
  return (
    `path(evenodd, "M0 0H${bw}V${bh}H0Z ` +
    `M${Math.round((rx + r) * 10) / 10} ${ry}` +
    `h${innerW}a${r} ${r} 0 0 1 ${r} ${r}` +
    `v${innerH}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${-innerW}a${r} ${r} 0 0 1 ${-r} ${-r}` +
    `v${-innerH}a${r} ${r} 0 0 1 ${r} ${-r}Z")`
  );
}

/**
 * Makes a hole in the page where the player is, so that the native picture behind the web view shows
 * through. The player's own box and its parents stop painting a background. Everything else lies under
 * the floating player without being part of it (the watch page's black slot, the cards under the mini
 * player): the outermost such element is cut out where the player is. Run again whenever the player
 * moves, and now and then, because React can swap these elements.
 */
function applyHole() {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    // Higher specificity than `#flow-player-root[data-fullscreen="true"]` in App.css so fullscreen
    // does not paint an opaque black rectangle over the native AVPlayer behind the web view.
    style.textContent =
      `#flow-player-root[${HOLE_ATTR}],#flow-player-root[${HOLE_ATTR}][data-fullscreen="true"],[${HOLE_ATTR}]{` +
      "background:transparent !important;background-color:transparent !important;background-image:none !important}" +
      "#flow-player-root video{opacity:0 !important}";
    document.head.appendChild(style);
  }
  const root = playerRoot();
  const content = playerContent();
  if (!root || !content) return;
  if (!content.hasAttribute(HOLE_ATTR)) content.setAttribute(HOLE_ATTR, "");
  if (!root.hasAttribute(HOLE_ATTR)) root.setAttribute(HOLE_ATTR, "");
  for (let element = root.parentElement; element; element = element.parentElement) {
    if (element.hasAttribute(HOLE_ATTR)) continue;
    const style = getComputedStyle(element);
    if (style.backgroundImage !== "none" || !isClear(style.backgroundColor)) element.setAttribute(HOLE_ATTR, "");
  }
  // GlobalVideoPlayer mounts a pointer-events-none glow host behind the docked player; make its
  // solid backdrop transparent so the native AVPlayer behind the webview shines through.
  document.querySelectorAll<HTMLElement>("[data-flow-glow-host]").forEach((host) => {
    if (!host.hasAttribute(HOLE_ATTR)) host.setAttribute(HOLE_ATTR, "");
  });
  const radius = Number.parseFloat(getComputedStyle(content).borderTopLeftRadius) || 0;
  cutOutUnder(root, content.getBoundingClientRect(), radius);
}

function isCompositedLayer(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  if (style.position === "sticky" || style.position === "fixed") return true;
  if (
    style.overflowY === "auto" ||
    style.overflowY === "scroll" ||
    style.overflowX === "auto" ||
    style.overflowX === "scroll"
  ) {
    return true;
  }
  if (style.transform !== "none" || style.willChange !== "auto") return true;
  if (style.backdropFilter && style.backdropFilter !== "none") return true;
  if (style.position !== "static" && style.zIndex !== "auto") return true;
  return false;
}

function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  return a.width >= 1 && a.height >= 1 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * Elements under `rect` that do not hold the player, each cut out where `rect` is: the outermost
 * sibling branch AND any WebKit GPU-composited descendant (`position: sticky`, nested scrollers,
 * `z-index` stacking contexts, transforms, backdrop-filters) that would otherwise break out of an
 * ancestor's `clip-path: path(evenodd, ...)` hole and paint page text over the native AVPlayer.
 *
 * IMPORTANT: In WebKit, `document.elementsFromPoint()` respects `clip-path`, so once an element
 * has a hole cut at `rect`, sampling inside `rect` no longer returns that element! We therefore
 * keep already-cut elements strictly by bounding-rect overlap (so a cut never deletes itself on the
 * next tick and oscillates opaque/transparent) and sample both just outside `rect` and inside it
 * to discover any newly overlapping elements.
 */
function isOverlayElement(element: HTMLElement): boolean {
  if (
    element === document.body ||
    element === document.documentElement ||
    element.id === "root"
  ) {
    return true;
  }
  if (
    element.matches('[role="dialog"], [aria-modal="true"], [data-flow-overlay="true"]') ||
    element.closest('[role="dialog"], [aria-modal="true"], [data-flow-overlay="true"]')
  ) {
    return true;
  }
  const style = getComputedStyle(element);
  if (style.position === "fixed") {
    const z = Number.parseInt(style.zIndex, 10);
    if (Number.isFinite(z) && z >= 40) return true;
  }
  return false;
}

function videoPictureRect(contentRect: DOMRect): DOMRect {
  const videoFit = usePlayerStore.getState().videoFit;
  if (videoFit !== "fit") return contentRect;
  const video = playerVideo();
  const vw = video?.videoWidth || 0;
  const vh = video?.videoHeight || 0;
  if (vw <= 0 || vh <= 0 || contentRect.width < 1 || contentRect.height < 1) return contentRect;
  const videoAspect = vw / vh;
  const boxAspect = contentRect.width / contentRect.height;
  if (Math.abs(videoAspect - boxAspect) < 0.02) return contentRect;
  if (boxAspect > videoAspect) {
    const w = contentRect.height * videoAspect;
    return new DOMRect(contentRect.left + (contentRect.width - w) / 2, contentRect.top, w, contentRect.height);
  }
  const h = contentRect.width / videoAspect;
  return new DOMRect(contentRect.left, contentRect.top + (contentRect.height - h) / 2, contentRect.width, h);
}

/**
 * Samples the current video frame from the active native iOS AVPlayer for Ambient Mode.
 * Returns null if the native player is not active or no frame is ready yet.
 */
export async function sampleNativePlayerFrame(width: number, height: number): Promise<Uint8ClampedArray | null> {
  if (!ON_IOS || !active) return null;
  try {
    const bytes = await invoke<number[] | null>("native_player_sample_frame", { width, height });
    if (!bytes || bytes.length !== width * height * 4) return null;
    return new Uint8ClampedArray(bytes);
  } catch {
    return null;
  }
}

function cutOutUnder(root: HTMLElement, rect: DOMRect, radius: number) {
  if (rect.width < 1 || rect.height < 1) {
    uncut();
    return;
  }
  const targets = new Set<HTMLElement>();
  const aboveRoot = new Set<HTMLElement>();

  // 1. Sample interior points FIRST in front-to-back paint order (`elementsFromPoint`).
  //    Anything painted BEFORE `root` (modals, Download/Save/Note dialogs, Search suggestions,
  //    popovers) sits ABOVE the video player and must NEVER be cut out.
  const inset = Math.min(4, rect.width / 4, rect.height / 4);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampX = (v: number) => Math.max(0, Math.min(vw - 1, v));
  const clampY = (v: number) => Math.max(0, Math.min(vh - 1, v));
  const interiorPoints: [number, number][] = [
    [cx, cy],
    [rect.left + inset, rect.top + inset],
    [rect.right - inset, rect.top + inset],
    [rect.left + inset, rect.bottom - inset],
    [rect.right - inset, rect.bottom - inset],
    [cx, rect.top + inset],
    [cx, rect.bottom - inset],
    [rect.left + inset, cy],
    [rect.right - inset, cy],
  ];
  const exteriorPoints: [number, number][] = [
    [cx, clampY(rect.top - 2)],
    [cx, clampY(rect.bottom + 2)],
    [clampX(rect.left - 2), cy],
    [clampX(rect.right + 2), cy],
  ];

  const markAbove = (el: HTMLElement) => {
    let cur: HTMLElement | null = el;
    while (cur && !cur.contains(root)) {
      aboveRoot.add(cur);
      cur = cur.parentElement;
    }
  };

  for (const [x, y] of interiorPoints) {
    const stack = document.elementsFromPoint(x, y);
    let seenRoot = false;
    for (const element of stack) {
      if (!(element instanceof HTMLElement)) continue;
      if (root.contains(element)) {
        seenRoot = true;
        continue;
      }
      if (!seenRoot) {
        markAbove(element);
        continue;
      }
      if (element.contains(root) || aboveRoot.has(element) || isOverlayElement(element)) continue;
      let cursor: HTMLElement = element;
      while (cursor.parentElement && !cursor.parentElement.contains(root)) {
        if (
          !aboveRoot.has(cursor) &&
          !isOverlayElement(cursor) &&
          isCompositedLayer(cursor) &&
          rectsOverlap(cursor.getBoundingClientRect(), rect)
        ) {
          targets.add(cursor);
        }
        cursor = cursor.parentElement;
      }
      if (!aboveRoot.has(cursor) && !isOverlayElement(cursor) && rectsOverlap(cursor.getBoundingClientRect(), rect)) {
        targets.add(cursor);
      }
    }
  }

  // 1b. AmbientGlow layers use `pointer-events: none` (so `elementsFromPoint` skips them). Cut the
  //     exact player rectangle out of them so the outer ambient glow still blooms around the video
  //     while the video picture itself shines cleanly through from the native AVPlayer behind.
  document.querySelectorAll<HTMLElement>("[data-player-ambient]").forEach((ambient) => {
    if (rectsOverlap(ambient.getBoundingClientRect(), rect)) {
      targets.add(ambient);
    }
  });

  // 2. Exterior rim points (outside the clip-path hole) so clipped containers beneath the player
  //    are still discovered, skipping anything above `root` or belonging to a modal/overlay.
  for (const [x, y] of exteriorPoints) {
    for (const element of document.elementsFromPoint(x, y)) {
      if (
        !(element instanceof HTMLElement) ||
        root.contains(element) ||
        element.contains(root) ||
        aboveRoot.has(element) ||
        isOverlayElement(element)
      ) {
        continue;
      }
      let cursor: HTMLElement = element;
      while (cursor.parentElement && !cursor.parentElement.contains(root)) {
        if (
          !aboveRoot.has(cursor) &&
          !isOverlayElement(cursor) &&
          isCompositedLayer(cursor) &&
          rectsOverlap(cursor.getBoundingClientRect(), rect)
        ) {
          targets.add(cursor);
        }
        cursor = cursor.parentElement;
      }
      if (!aboveRoot.has(cursor) && !isOverlayElement(cursor) && rectsOverlap(cursor.getBoundingClientRect(), rect)) {
        targets.add(cursor);
      }
    }
  }

  // 3. Preserve already-cut elements whose bounding box still overlaps the player rect, unless
  //    they are now above `root` or part of a modal/overlay.
  for (const element of appliedCuts.keys()) {
    if (
      !element.isConnected ||
      root.contains(element) ||
      element.contains(root) ||
      aboveRoot.has(element) ||
      isOverlayElement(element)
    ) {
      continue;
    }
    if (rectsOverlap(element.getBoundingClientRect(), rect)) {
      targets.add(element);
    }
  }

  const ambient = root.querySelector<HTMLElement>("[data-player-ambient]");

  // 4. Remove cuts from elements disconnected, above the player, or no longer overlapping.
  for (const [element] of [...appliedCuts]) {
    if (element === ambient) continue;
    if (!element.isConnected || !targets.has(element)) {
      element.style.removeProperty("clip-path");
      element.removeAttribute(CUT_ATTR);
      appliedCuts.delete(element);
    }
  }
  for (const target of targets) {
    const box = target.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    const x = rect.left - box.left;
    const y = rect.top - box.top;
    const nextPath = roundedHolePath(box.width, box.height, x, y, rect.width, rect.height, radius);
    if (appliedCuts.get(target) !== nextPath) {
      target.style.setProperty("clip-path", nextPath);
      target.setAttribute(CUT_ATTR, "");
      appliedCuts.set(target, nextPath);
    }
  }

  // 5. Punch the exact fitted video picture out of AmbientGlow so the glow spreads around the
  //    player and fills pillarbox/letterbox bars without ever painting over the native AVPlayer.
  if (ambient) {
    const box = ambient.getBoundingClientRect();
    const hole = videoPictureRect(rect);
    if (box.width >= 1 && box.height >= 1 && hole.width >= 1 && hole.height >= 1) {
      const x = hole.left - box.left;
      const y = hole.top - box.top;
      const holeRadius = hole.width < rect.width - 1 || hole.height < rect.height - 1 ? 0 : radius;
      const nextPath = roundedHolePath(box.width, box.height, x, y, hole.width, hole.height, holeRadius);
      if (appliedCuts.get(ambient) !== nextPath) {
        ambient.style.setProperty("clip-path", nextPath);
        ambient.setAttribute(CUT_ATTR, "");
        appliedCuts.set(ambient, nextPath);
      }
    }
  }
}

function removeHole() {
  document.getElementById(STYLE_ID)?.remove();
  for (const element of document.querySelectorAll(`[${HOLE_ATTR}]`)) element.removeAttribute(HOLE_ATTR);
  uncut();
}

function uncut() {
  for (const element of appliedCuts.keys()) {
    element.style.removeProperty("clip-path");
    element.removeAttribute(CUT_ATTR);
  }
  appliedCuts.clear();
  for (const element of document.querySelectorAll<HTMLElement>(`[${CUT_ATTR}]`)) {
    element.style.removeProperty("clip-path");
    element.removeAttribute(CUT_ATTR);
  }
}

/** Keeps the native picture where the page's player is, and closes it when the page's player goes. */
function track() {
  if (!active) return;
  frameCount += 1;
  const videoId = usePlayerStore.getState().currentVideo?.id ?? null;
  if (videoId !== openedVideoId) {
    // Another video: its own start takes over again. The page's element now belongs to it, so nothing
    // of the old one is handed back.
    void closeNative("none");
    return;
  }
  const frame = currentFrame();
  if (!frame) {
    missingFrames += 1;
    if (missingFrames > MISSING_FRAMES) {
      void closeNative("position");
      return;
    }
  } else {
    missingFrames = 0;
    const key = [frame.x, frame.y, frame.width, frame.height, frame.radius].map((n) => n.toFixed(1)).join(",");
    if (key !== lastFrameKey) {
      lastFrameKey = key;
      void invoke("native_player_set_frame", { frame }).catch(() => {});
      applyHole();
    } else if (frameCount % 6 === 0) {
      applyHole();
    }
  }
  window.requestAnimationFrame(track);
}

/** The longest side, in pixels, of the quality the native player may pick for `videoId` (0: any). */
function maxSizeFor(videoId: string): number {
  const picked = nativeQualityChoice(videoId);
  if (picked !== undefined) return maxSizeForHeight(picked);
  return maxSizeForHeight(heightOfQualitySetting(useAppSettingsStore.getState().values[SETTINGS.DEFAULT_QUALITY_WIFI]));
}

/** Hands the page's video, which has just started, to the native player. */
async function takeOver(video: HTMLVideoElement) {
  const current = usePlayerStore.getState().currentVideo;
  if (!current || pageOnly.has(current.id)) return;
  const frame = currentFrame();
  if (!frame) return;
  opening = true;
  try {
    const info = await resolveStreamInfo(current.id);
    // YouTube's HLS playlist carries both picture and sound.
    const url = info.hlsManifestUrl;
    if (!url || usePlayerStore.getState().currentVideo?.id !== current.id || video.paused) return;
    // Silenced before the native one starts, so no stretch of the video plays twice.
    const settings = { ...snapshotSettings(video), autoplay: true };
    realPause(video);
    const live = !!info.isLive;
    // AVPlayer starts a live broadcast at its live edge by itself.
    const start = !live && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const pickedAudio = nativeAudioChoice(current.id);
    try {
      await invoke("native_player_open", {
        url,
        start,
        frame: currentFrame() ?? frame,
        backdrop: pageBackdrop(),
        settings: {
          ...settings,
          maxSize: maxSizeFor(current.id),
          title: current.title,
          artist: current.channelName,
          artworkUrl: current.thumbnailUrl ?? null,
          audioLanguage: pickedAudio?.languageCode ?? null,
          audioLabel: pickedAudio?.label ?? null,
        },
      });
    } catch (error) {
      pageOnly.add(current.id);
      dbg(`native player could not open ${current.id}: ${String(error)}`);
      // A timed-out open may still finish on the main thread; it must not play beside the page.
      void invoke("native_player_close").catch(() => {});
      void video.play().catch(() => {});
      return;
    }
    if (usePlayerStore.getState().currentVideo?.id !== current.id) {
      void invoke("native_player_close").catch(() => {});
      return;
    }
    attachFacade(video, {
      time: start,
      ...settings,
      onFailed: (message) => {
        pageOnly.add(current.id);
        dbg(`native player gave up on ${current.id}: ${message}`);
        void closeNative("position");
      },
      onGone: () => void closeNative("position"),
    });
    active = true;
    openedVideoId = current.id;
    openedLive = live;
    lastFrameKey = "";
    missingFrames = 0;
    applyHole();
    window.requestAnimationFrame(track);
    dbg(`native player took over ${current.id} at ${start.toFixed(1)}s`);
  } finally {
    opening = false;
  }
}

/**
 * Closes the native player. With "position", the page's video is left where the native one stopped and
 * goes on playing if it was, so leaving the native player never loses the place.
 */
async function closeNative(handBack: "position" | "none") {
  if (!active) return;
  const video = playerVideo();
  const wasPlaying = video ? !video.paused : false;
  const wasLive = openedLive;
  active = false;
  openedVideoId = null;
  removeHole();
  const lastSeen = detachFacade();
  const closedAt = await invoke<number>("native_player_close").catch(() => 0);
  if (handBack === "none" || !video?.isConnected) return;
  const seconds = closedAt > 0 ? closedAt : lastSeen;
  if (!wasLive && Number.isFinite(seconds) && seconds > 0) video.currentTime = seconds;
  if (wasPlaying) void video.play().catch(() => {});
}

if (ON_IOS) {
  // Re-sync the native player frame and cutout across iOS rotation animations, where WKWebView's
  // frame can finish updating slightly after the first layout pass.
  const resyncAfterResize = () => {
    if (!active) return;
    lastFrameKey = "";
    const pushNow = () => {
      if (!active) return;
      const frame = currentFrame();
      if (!frame) return;
      lastFrameKey = [frame.x, frame.y, frame.width, frame.height, frame.radius].map((n) => n.toFixed(1)).join(",");
      void invoke("native_player_set_frame", { frame }).catch(() => {});
      applyHole();
    };
    pushNow();
    window.setTimeout(pushNow, 100);
    window.setTimeout(pushNow, 350);
  };
  window.addEventListener("resize", resyncAfterResize);
  window.addEventListener("orientationchange", resyncAfterResize);

  // A pick in the quality menu applies to the video playing now.
  onNativeQualityChoice((choice) => {
    if (!active || choice.videoId !== openedVideoId) return;
    void invoke("native_player_set_max_size", { size: maxSizeForHeight(choice.height) }).catch(() => {});
  });
  // A pick in the audio track menu switches the active HLS audible track on AVPlayer.
  onNativeAudioChoice((choice) => {
    if (!active || choice.videoId !== openedVideoId) return;
    void invoke("native_player_select_audio_track", {
      languageCode: choice.languageCode,
      label: choice.label,
    }).catch(() => {});
  });
  // Media events do not bubble, but a capturing listener on the document hears the player's video start.
  // Listen on `play` (fires before WKWebView outputs audio/video frames) as well as `playing` fallback
  // so videos never play briefly in WKWebView, stop, and restart from 0:00 in AVPlayer.
  const onVideoPlayStart = (event: Event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || video !== playerVideo()) return;
    if (active || opening || isNativePlayerActive()) return;
    void takeOver(video).catch((error) => dbg(`native player could not take over: ${String(error)}`));
  };
  document.addEventListener("play", onVideoPlayStart, true);
  document.addEventListener("playing", onVideoPlayStart, true);
}
