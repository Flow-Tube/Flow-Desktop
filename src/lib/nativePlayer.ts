import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { platform } from "@tauri-apps/plugin-os";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { getOfflineStream } from "./api/downloads";
import {
  playbackSourceOrder,
  readDownloadedVideoPlaybackMode,
  setActiveVideoPlaybackSource,
} from "./downloadedVideoPlayback";
import { findDownloadedRecord } from "./useDownloads";
import { dbg, playerVideo } from "./nativePip";
import { nativeAudioChoice, onNativeAudioChoice } from "./nativeAudio";
import { codecFamily } from "./codecHealth";
import { getString } from "./i18n/index";
import { loadNativeCodecs } from "./nativeCodecs";
import { maxSizeForHeight, nativeQualityChoice, onNativeQualityChoice } from "./nativeQuality";
import { startPlan, type StartPlan } from "./nativeQualityMenu";
import {
  attachFacade,
  detachFacade,
  expectSourceSwap,
  isFacadePending,
  isNativePlayerActive,
  markNativeOpened,
  nativePlayerKind,
  nativePlayerTime,
  snapshotSettings,
  takePendingOpenSettings,
  wantsPlayback,
  type NativePlayerKind,
  type PlaybackFailure,
} from "./nativeVideoFacade";
import { getActiveShortSession } from "./iosShortsSession";
import { youtubeThumbnailUrl } from "./thumbnails";
import { pickDirectUrl } from "./useShortStream";
import { leavePageAt, pagePlace } from "./pageStart";
import { mayRecover, recordRecovery, type Recoveries } from "./nativeRecovery";
import { recordPlayerEvent } from "./playerDiagnostics";
import { qualityPreferences } from "./qualityPreferences";
import { variantHeight } from "./qualityTier";
import { SETTINGS } from "./settings/schema";
import { readStreamInfoEntry, resolveStreamInfo } from "./streamResolution";
import { useUiStore } from "../store/useUiStore";
import type { StreamInfo } from "../types/video";

/**
 * The native player (src-tauri/src/ios_player.rs): on iOS the picture and sound of the current video come
 * from a native AVPlayer drawn BEHIND the web view, which is made see-through where the player is. That is
 * what lets the video float in Picture in Picture by itself when the app is left, and keep playing with the
 * screen locked, which a web `<video>` cannot. The page's own controls, gestures and subtitles stay on top
 * and drive it through a stand-in for the `<video>` element (nativeVideoFacade.ts).
 *
 * It takes over when the page's video starts playing, from YouTube's HLS playlist, live broadcasts too.
 * On that playlist AVPlayer picks the quality itself, held to at most the quality setting. A quality picked
 * in the menu, or a preferred codec other than H.264, plays from a playlist over just those streams
 * (src-tauri/src/ios_hls.rs), swapped in at the same moment of the video.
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
export const SHORT_ROOT_ATTR = "data-short-player-root";
/** Frames the player may be missing from the page before the native one is closed (about 0.7 s). */
const MISSING_FRAMES = 40;

/** A playlist and the longest side of the picture it is held to (0 for any size). */
type Source = { url: string; maxSize: number };

/** The tallest picture worth loading for the mini player and Picture in Picture. */
const SMALL_PLAYER_HEIGHT = 480;
/** A mini player opened only in passing keeps its quality. */
const STEP_DOWN_DELAY_MS = 1500;

/** Events of the native side that belong to no control (src-tauri/ios/FlowPlayback.m). */
const GLASS_EVENT = "ios-glass-player";
const PIP_ANSWER_MS = 4000;

type Frame = { x: number; y: number; width: number; height: number; radius: number };

let active = false;
let opening = false;
let openedKind: NativePlayerKind | null = null;
let openedVideoId: string | null = null;
let shortFit: "fit" | "zoom" = "zoom";
let shortResizeCleanup: (() => void) | null = null;
/** A live broadcast: the two players count its time differently, so no position passes between them. */
let openedLive = false;
/** The playing video's streams, and what it plays from now. */
let openedInfo: StreamInfo | null = null;
/** When those streams' links were issued. */
let openedAt = 0;
let source: Source | null = null;
/** Counts source changes, so a playlist that is ready late never replaces a newer pick. */
let sourceChange = 0;
/** Whether the small player's lower quality is in effect. */
let steppedDown = false;
let lastFrameKey = "";
let missingFrames = 0;
let frameCount = 0;
/** Cached `clip-path` per cut element so unchanged cuts are never torn down and re-applied mid-scroll. */
const appliedCuts = new Map<HTMLElement, string>();
/** Videos the native player failed on, and when: they stay with the page's player for a while. */
const pageOnly = new Map<string, number>();
const PAGE_ONLY_MS = 2 * 60_000;
/** The close still on its way to the native side, which must not take down a player opened after it. */
let closing: Promise<unknown> = Promise.resolve();
let recoveries: Recoveries | null = null;
/** New links walk the whole client ladder. */
const NEW_LINKS_TIMEOUT_MS = 25_000;

function isPageOnly(videoId: string): boolean {
  const since = pageOnly.get(videoId);
  if (since === undefined) return false;
  if (Date.now() - since < PAGE_ONLY_MS) return true;
  pageOnly.delete(videoId);
  return false;
}

function playerRoot(): HTMLElement | null {
  return document.getElementById("flow-player-root");
}

function shortRootFor(videoId?: string | null): HTMLElement | null {
  if (videoId) {
    return document.querySelector<HTMLElement>(`[${SHORT_ROOT_ATTR}="${videoId}"]`);
  }
  return document.querySelector<HTMLElement>(`[${SHORT_ROOT_ATTR}]`);
}

function playerContent(): HTMLElement | null {
  return playerRoot()?.querySelector<HTMLElement>("[data-player-content]") ?? null;
}

function activeRoot(): HTMLElement | null {
  return openedKind === "short" ? shortRootFor(openedVideoId) : playerRoot();
}

function activeContent(): HTMLElement | null {
  return openedKind === "short" ? activeRoot() : playerContent();
}

function activeVideo(): HTMLVideoElement | null {
  return openedKind === "short"
    ? (activeRoot()?.querySelector<HTMLVideoElement>("video") ?? null)
    : playerVideo();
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
function currentFrame(kind: NativePlayerKind = openedKind ?? "video", videoId: string | null = openedVideoId): Frame | null {
  const content = kind === "short" ? shortRootFor(videoId) : playerContent();
  if (!content) return null;
  const rect = content.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const contentRadius = Number.parseFloat(getComputedStyle(content).borderTopLeftRadius) || 0;
  const outer = content.closest<HTMLElement>(kind === "short" ? ".short-frame" : "[data-flow-player-frame]");
  const outerRadius = outer ? Number.parseFloat(getComputedStyle(outer).borderTopLeftRadius) || 0 : 0;
  const radius = contentRadius || Math.max(0, outerRadius - 1);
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

/** Original inline backgrounds saved before punching the native hole, to restore on close. */
const heldBackgrounds = new Map<HTMLElement, { color: [string, string]; image: [string, string] }>();

/**
 * Clears an element's background with inline `!important`, beating any higher-specificity
 * stylesheet rule or React inline background. Re-applied on each hole pass because React can
 * rewrite inline styles during updates.
 */
function clearBackground(element: HTMLElement) {
  if (!element.hasAttribute(HOLE_ATTR)) element.setAttribute(HOLE_ATTR, "");
  const style = element.style;
  if (!heldBackgrounds.has(element)) {
    heldBackgrounds.set(element, {
      color: [style.getPropertyValue("background-color"), style.getPropertyPriority("background-color")],
      image: [style.getPropertyValue("background-image"), style.getPropertyPriority("background-image")],
    });
  }
  style.setProperty("background-color", "transparent", "important");
  style.setProperty("background-image", "none", "important");
}

function releaseBackgrounds() {
  for (const [element, before] of heldBackgrounds) {
    const put = (name: string, [value, priority]: [string, string]) =>
      value ? element.style.setProperty(name, value, priority) : element.style.removeProperty(name);
    put("background-color", before.color);
    put("background-image", before.image);
  }
  heldBackgrounds.clear();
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
      `#flow-player-root video,[${SHORT_ROOT_ATTR}] video{opacity:0 !important}` +
      // The cut below makes the page a layer of its own, so its text can't rise above the glow any more.
      // Blended in, the glow tints the page and leaves the text as it is.
      `[data-flow-glow-host][${HOLE_ATTR}]{mix-blend-mode:screen}` +
      `:root[data-theme-variant="light"] [data-flow-glow-host][${HOLE_ATTR}]{mix-blend-mode:multiply}`;
    document.head.appendChild(style);
  }
  const root = activeRoot();
  const content = activeContent();
  if (!root || !content) return;
  clearBackground(content);
  clearBackground(root);
  for (let element = root.parentElement; element; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (element.hasAttribute(HOLE_ATTR) || style.backgroundImage !== "none" || !isClear(style.backgroundColor)) {
      clearBackground(element);
    }
  }
  // GlobalVideoPlayer mounts a pointer-events-none glow host behind the docked player; make its
  // solid backdrop transparent so the native AVPlayer behind the webview shines through.
  document.querySelectorAll<HTMLElement>("[data-flow-glow-host]").forEach((host) => {
    clearBackground(host);
  });
  const outer = root.closest<HTMLElement>(openedKind === "short" ? ".short-frame" : "[data-flow-player-frame]");
  const holeEl = outer && outer.clientWidth > 0 && outer.clientHeight > 0 ? outer : content;
  const radius =
    Number.parseFloat(getComputedStyle(holeEl).borderTopLeftRadius) ||
    Number.parseFloat(getComputedStyle(content).borderTopLeftRadius) ||
    0;
  cutOutUnder(root, holeEl.getBoundingClientRect(), radius);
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

  const isVerticalScroller = (el: HTMLElement): boolean => {
    const style = getComputedStyle(el);
    return style.overflowY === "auto" || style.overflowY === "scroll";
  };

  // When an ancestor outside `root` is itself a vertical scroll viewport (e.g. `#flow-page-pane`
  // behind the floating mini player), clip that stationary viewport rather than scrolling cards/shelves
  // inside it — otherwise WebKit's scroll compositor carries a child's `clip-path` hole up the screen
  // as a dark ghost box during momentum flings.
  const addCutTargets = (start: HTMLElement) => {
    const chain: HTMLElement[] = [];
    let cursor: HTMLElement = start;
    while (cursor.parentElement && !cursor.parentElement.contains(root)) {
      chain.push(cursor);
      cursor = cursor.parentElement;
    }
    chain.push(cursor);

    let stationaryScrollerIdx = -1;
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      if (isVerticalScroller(chain[i]!)) {
        stationaryScrollerIdx = i;
        break;
      }
    }

    const from = stationaryScrollerIdx >= 0 ? stationaryScrollerIdx : 0;
    for (let i = from; i < chain.length; i += 1) {
      const node = chain[i]!;
      const isTop = i === chain.length - 1;
      if (
        !aboveRoot.has(node) &&
        !isOverlayElement(node) &&
        (isTop || i === stationaryScrollerIdx || isCompositedLayer(node)) &&
        rectsOverlap(node.getBoundingClientRect(), rect)
      ) {
        targets.add(node);
      }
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
      addCutTargets(element);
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
      addCutTargets(element);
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
  releaseBackgrounds();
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

/** Pushes the current frame and hole immediately, for main-thread animations that move the player. */
export function syncNativePlayerFrameNow(): void {
  if (!active) return;
  const frame = currentFrame();
  if (!frame) return;
  const key = [frame.x, frame.y, frame.width, frame.height, frame.radius].map((n) => n.toFixed(1)).join(",");
  if (key !== lastFrameKey) {
    lastFrameKey = key;
    void invoke("native_player_set_frame", { frame }).catch(() => {});
    applyHole();
  }
}

/** Keeps the native picture where the page's player is, and closes it when the page's player goes. */
function track() {
  if (!active) return;
  frameCount += 1;
  if (openedKind === "short") {
    if (!shortRootFor(openedVideoId)) {
      void closeNative("none");
      return;
    }
  } else {
    const videoId = usePlayerStore.getState().currentVideo?.id ?? null;
    if (videoId !== openedVideoId) {
      // Another video: its own start takes over again. The page's element now belongs to it, so nothing
      // of the old one is handed back.
      void closeNative("none");
      return;
    }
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

const defaultSource = (info: StreamInfo, maxHeight: number | null): Source | null =>
  info.hlsManifestUrl ? { url: info.hlsManifestUrl, maxSize: maxSizeForHeight(maxHeight) } : null;

/** What to play `info` from: the pick in the menu, else what the settings ask for. */
async function planFor(videoId: string, info: StreamInfo): Promise<StartPlan> {
  const support = await loadNativeCodecs();
  const picked = nativeQualityChoice(videoId);
  if (picked) {
    // The links are new when the video was resolved again since the pick.
    const variant = info.variants.find((candidate) => candidate.id === picked.id) ?? picked;
    return { kind: "streams", variants: [variant], variant };
  }
  const preferences = qualityPreferences();
  return startPlan(info.variants, picked === null ? { ...preferences, quality: "Auto" } : preferences, support);
}

/**
 * The playlist for `plan`. H.264 that can't be served on its own still plays from the default playlist,
 * held to that height; another codec is null then, and `fellBack` says so.
 */
async function sourceFor(info: StreamInfo, plan: StartPlan): Promise<{ source: Source | null; fellBack: boolean }> {
  if (plan.kind === "default" || info.isLive) {
    const maxHeight = plan.kind === "default" ? plan.maxHeight : plan.variant ? variantHeight(plan.variant) : null;
    return { source: defaultSource(info, maxHeight), fellBack: false };
  }
  const url = await invoke<string | null>("native_codec_playlist", {
    variants: plan.variants,
    audioTracks: info.audioTracks,
  }).catch((error) => {
    recordPlayerEvent(`no playlist for the picked streams: ${String(error)}`);
    return null;
  });
  if (url) return { source: { url, maxSize: 0 }, fellBack: false };
  const first = plan.variants[0];
  return {
    source: defaultSource(info, first ? variantHeight(first) : null),
    fellBack: codecFamily(first?.mimeType) !== "h264",
  };
}

const samePlace = (a: Source | null, b: Source) => a?.url === b.url;

/** Moves the playing video to `next` without losing its place; `onFailed` gets it back when that fails. */
async function changeSource(next: Source, onFailed: (failure: PlaybackFailure) => void) {
  const previous = source;
  if (samePlace(previous, next)) {
    if (previous!.maxSize !== next.maxSize) {
      source = next;
      await invoke("native_player_set_max_size", { size: next.maxSize }).catch(() => {});
    }
    return;
  }
  source = next;
  const handedOver = expectSourceSwap((failure) => {
    recordPlayerEvent(`the other playlist failed: ${failure.message}`);
    onFailed(failure);
  });
  await invoke("native_player_replace", { url: next.url, maxSize: next.maxSize }).catch((error) => {
    recordPlayerEvent(`the source could not be replaced: ${String(error)}`);
    source = previous;
  });
  handedOver();
}

/**
 * New links for the playing video after its own stopped working, taken up where it stopped. A refusal is
 * reported first, so they are asked for under a new visitor or from a client that still serves this one.
 * False when that isn't worth another try or brought nothing.
 */
async function recover(failure: PlaybackFailure): Promise<boolean> {
  const videoId = openedVideoId;
  const refusedUrl = source?.url;
  const position = nativePlayerTime() ?? 0;
  if (!active || !videoId || !refusedUrl || !openedInfo || !mayRecover(recoveries, videoId, position)) return false;
  recoveries = recordRecovery(recoveries, videoId, position);
  recordPlayerEvent(
    `native player stopped at ${Math.round(position)}s (${failure.refused ? "refused" : "not refused"}): ` +
      `${failure.message}; new links, try ${recoveries.count}`,
  );
  // Holds the page on "buffering" from here on.
  const handedOver = expectSourceSwap((again) => void giveUp(again));
  if (failure.refused) {
    const issuedAt = readStreamInfoEntry(videoId)?.resolvedAt ?? openedAt;
    await invoke("ios_links_refused", { url: refusedUrl, ageSeconds: (Date.now() - issuedAt) / 1000 }).catch(() => {});
  }
  try {
    const info = await resolveStreamInfo(videoId, {
      refresh: true,
      plainLinks: openedKind === "short",
      timeoutMs: NEW_LINKS_TIMEOUT_MS,
    });
    const { source: next } = await sourceFor(info, await planFor(videoId, info));
    if (!active || openedVideoId !== videoId) return true;
    if (!next) return false;
    // A pick made meanwhile is in the plan already, and its own playlist has the old links.
    sourceChange += 1;
    openedInfo = info;
    openedAt = Date.now();
    source = next;
    steppedDown = false;
    await invoke("native_player_replace", {
      url: next.url,
      maxSize: next.maxSize,
      start: info.isLive ? null : (nativePlayerTime() ?? position),
    });
    handedOver();
    recordPlayerEvent(`native player goes on with new links at ${Math.round(position)}s`);
    return true;
  } catch (error) {
    recordPlayerEvent(`no new links for the native player: ${String(error)}`);
    return !active || openedVideoId !== videoId;
  }
}

/** The last ways to go on after a failure: new links, the default playlist, then the page's own player. */
async function giveUp(failure: PlaybackFailure): Promise<void> {
  const videoId = openedVideoId;
  if (!active || !videoId || (await recover(failure))) return;
  const fallback = openedInfo ? defaultSource(openedInfo, null) : null;
  // The chosen streams failing says nothing about the default playlist, so that is tried first.
  if (fallback && !samePlace(source, fallback) && !failure.refused) {
    await changeSource(fallback, (again) => leaveToPage(videoId, again));
    return;
  }
  leaveToPage(videoId, failure);
}

function leaveToPage(videoId: string, failure: PlaybackFailure) {
  if (openedVideoId !== videoId) return;
  pageOnly.set(videoId, Date.now());
  recordPlayerEvent(`native player gave up on ${videoId}: ${failure.message}`);
  void closeNative("position");
}

function sayQualityFailed() {
  useUiStore.getState().showToast({ variant: "error", message: getString("ios_quality_failed") });
}

/** Plays the video from what the menu and the settings now ask for. */
async function applyQuality() {
  const info = openedInfo;
  const videoId = openedVideoId;
  if (!active || !info || !videoId) return;
  const change = ++sourceChange;
  const { source: next, fellBack } = await sourceFor(info, await planFor(videoId, info));
  if (!active || change !== sourceChange || !next) return;
  if (fellBack) sayQualityFailed();
  await changeSource(next, (failure) => {
    // Refused links fail in every quality.
    if (failure.refused) {
      void giveUp(failure);
      return;
    }
    sayQualityFailed();
    const fallback = defaultSource(info, null);
    if (active && openedInfo === info && fallback) void changeSource(fallback, () => void closeNative("position"));
  });
}

const lowersSmallPlayer = () =>
  useAppSettingsStore.getState().values[SETTINGS.LOWER_QUALITY_IN_MINI_PLAYER] === "true";

const showsSmallPicture = () => usePlayerStore.getState().videoPlayerMode === "pip";

let stepTimer = 0;

/** Steps the quality down while the picture is small, and back up when it is large again. */
function followPictureSize() {
  window.clearTimeout(stepTimer);
  // Another playlist while the app is being left would end the Picture in Picture that is starting, and
  // the sound behind a locked screen; AVPlayer itself takes less for the floating window.
  if (!active || openedKind !== "video" || openedLive || document.hidden) return;
  const small = showsSmallPicture() && lowersSmallPlayer();
  if (small === steppedDown) return;
  stepTimer = window.setTimeout(
    () => {
      if (!active || !openedInfo || document.hidden) return;
      steppedDown = small;
      if (!small) {
        void applyQuality();
        return;
      }
      sourceChange += 1;
      const lower = defaultSource(openedInfo, SMALL_PLAYER_HEIGHT);
      if (lower) void changeSource(lower, () => void applyQuality());
    },
    small ? STEP_DOWN_DELAY_MS : 0,
  );
}

/** The mini player always shows the whole picture, as the page's player does. */
function applyFit() {
  if (!active) return;
  if (openedKind === "short") {
    void invoke("native_player_set_fit", { fit: shortFit }).catch(() => {});
    return;
  }
  const { videoFit, videoPlayerMode } = usePlayerStore.getState();
  void invoke("native_player_set_fit", { fit: videoPlayerMode === "pip" ? "fit" : videoFit }).catch(() => {});
}

/** Hands a pending `<video>` back to the web player if native open was aborted or failed. */
function giveBackPending(
  video: HTMLVideoElement,
  reason: "video-changed" | "no-source" | "failed",
  live: boolean,
) {
  const shouldPlay = wantsPlayback();
  const lastTime = detachFacade();
  if (reason === "video-changed" || !video.isConnected) return;
  if (!live && Number.isFinite(lastTime) && lastTime > 0.3) leavePageAt(video, lastTime);
  if (shouldPlay) void video.play().catch(() => {});
}

/** Hands the page's video, which has just started, to the native player. */
async function takeOver(video: HTMLVideoElement) {
  const current = usePlayerStore.getState().currentVideo;
  if (!current || isPageOnly(current.id)) return;
  if (active && openedKind === "short") await closeNative("none");
  const frame = currentFrame("video", current.id);
  if (!frame) return;
  opening = true;
  const initialSettings = { ...snapshotSettings(video), autoplay: true };
  const initialStart = pagePlace(video);
  // Stand in immediately (pending) so the web `<video>` is silenced before it outputs frames/audio
  // and any seeks, pauses, rate or volume changes during stream resolution are preserved.
  attachFacade(
    video,
    {
      kind: "video",
      rootSelector: "#flow-player-root",
      time: initialStart,
      ...initialSettings,
      onFailed: (failure) => void giveUp(failure),
      onGone: () => void closeNative("position"),
    },
    { pending: true },
  );
  let live = false;
  let info: StreamInfo | null = null;
  let first: Source | null = null;
  try {
    await useDownloadsLibraryStore.getState().ensureLoaded().catch(() => undefined);
    const hasDownload = !!findDownloadedRecord(current.id, "video");
    const mode = readDownloadedVideoPlaybackMode();
    const order = playbackSourceOrder(hasDownload, mode);

    for (const attempt of order) {
      if (attempt === "offline") {
        try {
          const offline = await getOfflineStream(current.id, "video");
          if (usePlayerStore.getState().currentVideo?.id !== current.id || !isFacadePending()) {
            giveBackPending(video, "video-changed", live);
            return;
          }
          first = { url: offline.url, maxSize: 0 };
          info = null;
          live = false;
          setActiveVideoPlaybackSource(current.id, mode === "stream" ? "offline-fallback" : "offline");
          break;
        } catch (offlineError) {
          recordPlayerEvent(`native player offline open failed for ${current.id}: ${String(offlineError)}`);
        }
      } else {
        try {
          const resolved = await resolveStreamInfo(current.id);
          live = !!resolved.isLive;
          if (usePlayerStore.getState().currentVideo?.id !== current.id || !isFacadePending()) {
            giveBackPending(video, "video-changed", live);
            return;
          }
          if (!resolved.hlsManifestUrl) {
            if (order[order.length - 1] === "stream") {
              pageOnly.set(current.id, Date.now());
              giveBackPending(video, "no-source", live);
              return;
            }
            continue;
          }
          const { source: onlineSource } = await sourceFor(resolved, await planFor(current.id, resolved));
          if (usePlayerStore.getState().currentVideo?.id !== current.id || !isFacadePending()) {
            giveBackPending(video, "video-changed", live);
            return;
          }
          if (!onlineSource) {
            if (order[order.length - 1] === "stream") {
              pageOnly.set(current.id, Date.now());
              giveBackPending(video, "no-source", live);
              return;
            }
            continue;
          }
          info = resolved;
          first = onlineSource;
          setActiveVideoPlaybackSource(current.id, "stream");
          break;
        } catch (streamError) {
          recordPlayerEvent(`native player stream resolve failed for ${current.id}: ${String(streamError)}`);
          if (attempt === order[order.length - 1]) throw streamError;
        }
      }
    }
    if (!first) {
      pageOnly.set(current.id, Date.now());
      giveBackPending(video, "no-source", live);
      return;
    }
    const openArgs = takePendingOpenSettings();
    // AVPlayer starts a live broadcast at its live edge by itself.
    const start = live ? 0 : (openArgs.sought ? openArgs.start : pagePlace(video) || openArgs.start);
    const pickedAudio = nativeAudioChoice(current.id);
    await closing;
    if (usePlayerStore.getState().currentVideo?.id !== current.id || !isFacadePending()) {
      giveBackPending(video, "video-changed", live);
      return;
    }
    try {
      await invoke("native_player_open", {
        url: first.url,
        start,
        frame: currentFrame("video", current.id) ?? frame,
        backdrop: pageBackdrop(),
        settings: {
          autoplay: openArgs.autoplay,
          rate: openArgs.rate,
          volume: openArgs.volume,
          muted: openArgs.muted,
          maxSize: first.maxSize,
          title: current.title,
          artist: current.channelName,
          artworkUrl: current.thumbnailUrl ?? null,
          audioLanguage: pickedAudio?.languageCode ?? null,
          audioLabel: pickedAudio?.label ?? null,
          looping: false,
          preferTrackNav: false,
          canNext: true,
          canPrev: true,
        },
      });
    } catch (error) {
      pageOnly.set(current.id, Date.now());
      recordPlayerEvent(`native player could not open ${current.id}: ${String(error)}`);
      // A timed-out open may still finish on the main thread; it must not play beside the page.
      void invoke("native_player_close").catch(() => {});
      giveBackPending(video, "failed", live);
      return;
    }
    if (usePlayerStore.getState().currentVideo?.id !== current.id || !isFacadePending()) {
      void invoke("native_player_close").catch(() => {});
      giveBackPending(video, "video-changed", live);
      return;
    }
    markNativeOpened();
    active = true;
    openedKind = "video";
    openedVideoId = current.id;
    openedLive = live;
    openedInfo = info;
    openedAt = readStreamInfoEntry(current.id)?.resolvedAt ?? Date.now();
    source = first;
    steppedDown = false;
    lastFrameKey = "";
    missingFrames = 0;
    applyHole();
    window.requestAnimationFrame(track);
    recordPlayerEvent(`native player took over ${current.id} at ${Math.round(start)}s`);
    dbg(`native player took over ${current.id} at ${start.toFixed(1)}s`);
    applyFit();
    followPictureSize();
  } catch (error) {
    if (isFacadePending()) {
      pageOnly.set(current.id, Date.now());
      giveBackPending(video, "failed", live);
    }
    throw error;
  } finally {
    opening = false;
    // Another video that started while this one was being opened was turned away.
    const waiting = document.querySelector<HTMLVideoElement>("#flow-player-root video");
    if (!active && waiting && !waiting.paused && usePlayerStore.getState().currentVideo?.id !== current.id) {
      void takeOver(waiting).catch((error) => dbg(`native player could not take over: ${String(error)}`));
    }
  }
}

/** Hands the active Short to the native AVPlayer for hardware PiP, lock-screen Now Playing, and seamless looping. */
async function takeOverShort(video: HTMLVideoElement, shortId: string) {
  if (!shortId || isPageOnly(shortId)) return;
  if (active && (openedKind !== "short" || openedVideoId !== shortId)) {
    await closeNative("none");
  }
  const rootSelector = `[${SHORT_ROOT_ATTR}="${shortId}"]`;
  const root = shortRootFor(shortId);
  if (!root || !root.contains(video)) return;
  const frame = currentFrame("short", shortId);
  if (!frame) return;
  opening = true;
  const initialSettings = { ...snapshotSettings(video, rootSelector), autoplay: true };
  const initialStart = Number.isFinite(video.currentTime) && video.currentTime > 0 ? video.currentTime : 0;
  attachFacade(
    video,
    {
      kind: "short",
      rootSelector,
      time: initialStart,
      ...initialSettings,
      onFailed: (failure) => void giveUp(failure),
      onGone: () => void closeNative("position"),
    },
    { pending: true },
  );
  try {
    const info = await resolveStreamInfo(shortId, { plainLinks: true });
    if (!shortRootFor(shortId)?.contains(video) || !isFacadePending()) {
      giveBackPending(video, "video-changed", false);
      return;
    }
    let first: Source | null = null;
    if (info.hlsManifestUrl) {
      first = (await sourceFor(info, await planFor(shortId, info))).source;
    }
    if (!first) {
      const direct = pickDirectUrl(info);
      if (direct) first = { url: direct, maxSize: 0 };
    }
    if (!shortRootFor(shortId)?.contains(video) || !isFacadePending()) {
      giveBackPending(video, "video-changed", false);
      return;
    }
    if (!first) {
      pageOnly.set(shortId, Date.now());
      giveBackPending(video, "no-source", false);
      return;
    }

    const openArgs = takePendingOpenSettings();
    const start = openArgs.start > 0 ? openArgs.start : 0;
    const pickedAudio = nativeAudioChoice(shortId);
    const session = getActiveShortSession();
    const match = session?.id === shortId ? session : null;
    const title = match?.title?.trim() || "Short";
    const artist = match?.channelName?.trim() || "";
    const artworkUrl = match?.thumbnailUrl || youtubeThumbnailUrl(shortId);
    const looping = match?.looping ?? true;
    const canNext = match?.canGoNext ?? true;
    const canPrev = match?.canGoPrevious ?? false;

    await closing;
    if (!shortRootFor(shortId)?.contains(video) || !isFacadePending()) {
      giveBackPending(video, "video-changed", false);
      return;
    }
    try {
      await invoke("native_player_open", {
        url: first.url,
        start,
        frame: currentFrame("short", shortId) ?? frame,
        backdrop: [0, 0, 0],
        settings: {
          autoplay: openArgs.autoplay,
          rate: openArgs.rate,
          volume: openArgs.volume,
          muted: openArgs.muted,
          maxSize: first.maxSize,
          title,
          artist,
          artworkUrl,
          audioLanguage: pickedAudio?.languageCode ?? null,
          audioLabel: pickedAudio?.label ?? null,
          looping,
          preferTrackNav: true,
          canNext,
          canPrev,
        },
      });
    } catch (error) {
      pageOnly.set(shortId, Date.now());
      recordPlayerEvent(`native player could not open short ${shortId}: ${String(error)}`);
      void invoke("native_player_close").catch(() => {});
      giveBackPending(video, "failed", false);
      return;
    }

    if (!shortRootFor(shortId)?.contains(video) || !isFacadePending()) {
      void invoke("native_player_close").catch(() => {});
      giveBackPending(video, "video-changed", false);
      return;
    }

    markNativeOpened();
    active = true;
    openedKind = "short";
    openedVideoId = shortId;
    openedLive = false;
    openedInfo = info;
    openedAt = Date.now();
    source = first;
    steppedDown = false;
    shortFit = video.videoWidth > 0 && video.videoHeight > 0 && video.videoWidth > video.videoHeight ? "fit" : "zoom";
    lastFrameKey = "";
    missingFrames = 0;
    shortResizeCleanup?.();
    const syncShortFit = () => {
      if (!active || openedKind !== "short" || openedVideoId !== shortId) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        const nextFit = video.videoWidth > video.videoHeight ? "fit" : "zoom";
        if (nextFit !== shortFit) {
          shortFit = nextFit;
          applyFit();
        }
      }
    };
    video.addEventListener("loadedmetadata", syncShortFit);
    video.addEventListener("resize", syncShortFit);
    shortResizeCleanup = () => {
      video.removeEventListener("loadedmetadata", syncShortFit);
      video.removeEventListener("resize", syncShortFit);
    };

    applyHole();
    window.requestAnimationFrame(track);
    recordPlayerEvent(`native player took over short ${shortId} at ${Math.round(start)}s`);
    dbg(`native player took over short ${shortId} at ${start.toFixed(1)}s`);
    applyFit();
  } catch (error) {
    if (isFacadePending()) {
      pageOnly.set(shortId, Date.now());
      giveBackPending(video, "failed", false);
    }
    throw error;
  } finally {
    opening = false;
    const nextShortRoot = shortRootFor();
    const nextShortId = nextShortRoot?.getAttribute(SHORT_ROOT_ATTR) ?? null;
    const waitingShort = nextShortRoot?.querySelector<HTMLVideoElement>("video") ?? null;
    if (!active && nextShortId && nextShortId !== shortId && waitingShort && !waitingShort.paused) {
      void takeOverShort(waitingShort, nextShortId).catch((error) =>
        dbg(`native player could not take over short: ${String(error)}`),
      );
    }
  }
}

/** Closes the native player if it currently owns the active Short (or the given `shortId`). */
export async function closeNativeShort(shortId?: string): Promise<void> {
  if (!active) {
    if (isFacadePending() && nativePlayerKind() === "short") detachFacade();
    return;
  }
  if (openedKind !== "short") return;
  if (shortId && openedVideoId !== shortId) return;
  await closeNative("none");
}

/** Updates Now Playing metadata on the active native Short without restarting playback. */
export function updateNativeShortMetadata(
  shortId: string,
  meta: { title: string; artist: string; artworkUrl: string | null },
): void {
  if (!ON_IOS || !active || openedKind !== "short" || openedVideoId !== shortId) return;
  void invoke("native_player_update_metadata", {
    title: meta.title,
    artist: meta.artist,
    artworkUrl: meta.artworkUrl,
  }).catch(() => {});
}

/** Updates lock-screen Previous/Next availability on the active native Short. */
export function updateNativeShortNavigation(shortId: string, canNext: boolean, canPrev: boolean): void {
  if (!ON_IOS || !active || openedKind !== "short" || openedVideoId !== shortId) return;
  void invoke("native_player_set_navigation", { canNext, canPrev }).catch(() => {});
}

/** Updates native looping on the active Short. */
export function updateNativeShortLoop(shortId: string, looping: boolean): void {
  if (!ON_IOS || !active || openedKind !== "short" || openedVideoId !== shortId) return;
  void invoke("native_player_set_loop", { looping }).catch(() => {});
}

/**
 * Closes the native player. With "position", the page's video is left where the native one stopped and
 * goes on playing if it was, so leaving the native player never loses the place.
 */
async function closeNative(handBack: "position" | "none") {
  if (!active) return;
  const video = activeVideo();
  const wasPlaying = video ? !video.paused : false;
  const wasLive = openedLive;
  active = false;
  openedKind = null;
  openedVideoId = null;
  openedInfo = null;
  source = null;
  sourceChange += 1;
  window.clearTimeout(stepTimer);
  shortResizeCleanup?.();
  shortResizeCleanup = null;
  removeHole();
  const lastSeen = detachFacade();
  const close = invoke<number>("native_player_close").catch(() => 0);
  closing = close;
  const closedAt = await close;
  if (handBack === "none" || !video?.isConnected) return;
  const seconds = closedAt > 0 ? closedAt : lastSeen;
  if (!wasLive && Number.isFinite(seconds) && seconds > 0) leavePageAt(video, seconds);
  if (wasPlaying) void video.play().catch(() => {});
}

/**
 * Floats the playing video in Picture in Picture, or brings it back. False when this device or video
 * can't. `onFailed` runs when iOS turned the window down after all.
 */
export async function toggleNativePlayerPip(onFailed: () => void): Promise<boolean> {
  const stop = await listen<{ type: string }>(GLASS_EVENT, ({ payload }) => {
    if (payload.type === "pipFailed") onFailed();
  });
  window.setTimeout(stop, PIP_ANSWER_MS);
  return invoke<boolean>("native_player_toggle_pip").catch(() => false);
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

  // Keep the clip-path cutout aligned with scrolling content beneath a sticky player
  // (where the player's own frame rect does not move, so track() would otherwise only
  // refresh the hole every 6 frames).
  let scrollHoleRaf = 0;
  const resyncHoleOnScroll = () => {
    if (!active || scrollHoleRaf) return;
    scrollHoleRaf = window.requestAnimationFrame(() => {
      scrollHoleRaf = 0;
      if (active) applyHole();
    });
  };
  document.addEventListener("scroll", resyncHoleOnScroll, { capture: true, passive: true });

  // A pick in the quality menu applies to the video playing now.
  onNativeQualityChoice((choice) => {
    if (active && choice.videoId === openedVideoId) {
      void applyQuality();
      return;
    }
    // The page's player can't play a picked stream, so a pick gives a native player that failed to
    // start (a slow connection is enough for that) another try, now with the picked one.
    const regularVideo = document.querySelector<HTMLVideoElement>("#flow-player-root video");
    if (!active && !opening && pageOnly.delete(choice.videoId)) {
      if (regularVideo && !regularVideo.paused) {
        void takeOver(regularVideo).catch((error) => recordPlayerEvent(`native player could not take over: ${String(error)}`));
      } else {
        const shortRoot = shortRootFor(choice.videoId);
        const shortVideo = shortRoot?.querySelector<HTMLVideoElement>("video") ?? null;
        if (shortVideo && !shortVideo.paused) {
          void takeOverShort(shortVideo, choice.videoId).catch((error) =>
            recordPlayerEvent(`native player could not take over short: ${String(error)}`),
          );
        }
      }
    }
  });
  document.addEventListener("visibilitychange", followPictureSize);
  usePlayerStore.subscribe((state, previous) => {
    if (state.videoPlayerMode !== previous.videoPlayerMode) followPictureSize();
    if (state.videoPlayerMode !== previous.videoPlayerMode || state.videoFit !== previous.videoFit) applyFit();
  });
  // Switching between Downloaded (offline) and Stream online takes effect right away on the open downloaded video.
  useAppSettingsStore.subscribe((state, previous) => {
    if (state.values[SETTINGS.DOWNLOADED_VIDEO_PLAYBACK] === previous.values[SETTINGS.DOWNLOADED_VIDEO_PLAYBACK]) return;
    if (!active || openedKind !== "video" || !openedVideoId || !findDownloadedRecord(openedVideoId, "video")) return;
    const regularVideo = document.querySelector<HTMLVideoElement>("#flow-player-root video");
    void closeNative("position").then(() => {
      if (regularVideo && !opening) {
        void takeOver(regularVideo).catch((error) => recordPlayerEvent(`native player source switch failed: ${String(error)}`));
      }
    });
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
    if (!(video instanceof HTMLVideoElement)) return;
    const regularVideo = document.querySelector<HTMLVideoElement>("#flow-player-root video");
    if (video === regularVideo) {
      if (opening) return;
      if (active && openedKind === "video") return;
      void takeOver(video).catch((error) => dbg(`native player could not take over: ${String(error)}`));
      return;
    }
    const shortRoot = video.closest<HTMLElement>(`[${SHORT_ROOT_ATTR}]`);
    const shortId = shortRoot?.getAttribute(SHORT_ROOT_ATTR);
    if (!shortId) return;
    if (opening) return;
    if (active && openedKind === "short" && openedVideoId === shortId) return;
    if (isNativePlayerActive() && openedKind === "short" && openedVideoId === shortId) return;
    void takeOverShort(video, shortId).catch((error) => dbg(`native player could not take over short: ${String(error)}`));
  };
  document.addEventListener("play", onVideoPlayStart, true);
  document.addEventListener("playing", onVideoPlayStart, true);
}
