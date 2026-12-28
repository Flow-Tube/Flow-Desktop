import { syncNativePlayerFrameNow } from "../nativePlayer";

/**
 * The page's own bars above the tab bar (Continue watching, audio only, a video playing elsewhere) and the
 * floating video go down with it while someone scrolls, as the native music player does. App.css moves pure
 * HTML bars carrying `data-docked-bar`; the floating video frame is stepped on the main thread so the native
 * AVPlayer view behind it stays locked to its HTML frame on every animation frame.
 */
const ATTRIBUTE = "data-bars-down";
const FRAME = "[data-flow-player-frame]";
const DOCKED = "data-docked-bar";
/** A frame that ends this close above the tab bar rests on it. */
const RESTING_PX = 40;
/** Matches the native tab bar's slide duration (ios_glass/tab_bar.rs). */
const SLIDE_MS = 320;

const cssPx = (name: string) => Number.parseFloat(document.documentElement.style.getPropertyValue(name)) || 0;

/** Smoothstep S-curve: zero initial velocity keeps UIKit's native AVPlayer and WKWebView frame-locked. */
function easeBarSlide(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

let frameAnim = 0;
let frameOffset = 0;
let miniSlideAnim = 0;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function cancelMiniFrameSlide(): void {
  if (miniSlideAnim && typeof window !== "undefined") {
    window.cancelAnimationFrame(miniSlideAnim);
    miniSlideAnim = 0;
  }
}

/**
 * Smoothly slides the floating video mini-player between two transforms when bottom chrome
 * (such as the native Music Mini-Player) moves on scroll, keeping the native AVPlayer view
 * behind it frame-locked on every animation frame.
 */
export function slideMiniFrame(
  frame: HTMLElement,
  from: { x: number; y: number },
  to: { x: number; y: number },
  onStep: (x: number, y: number) => void,
): void {
  cancelMiniFrameSlide();
  if (
    (Math.abs(to.x - from.x) < 0.5 && Math.abs(to.y - from.y) < 0.5) ||
    reducedMotion() ||
    typeof window === "undefined" ||
    typeof window.requestAnimationFrame !== "function"
  ) {
    onStep(to.x, to.y);
    syncNativePlayerFrameNow();
    return;
  }
  const started = performance.now();
  const step = (now: number) => {
    if (!frame.isConnected) {
      miniSlideAnim = 0;
      return;
    }
    const progress = Math.min(1, (now - started) / SLIDE_MS);
    const t = easeBarSlide(progress);
    const x = progress >= 1 ? to.x : from.x + (to.x - from.x) * t;
    const y = progress >= 1 ? to.y : from.y + (to.y - from.y) * t;
    onStep(x, y);
    window.requestAnimationFrame(() => syncNativePlayerFrameNow());
    miniSlideAnim = progress < 1 ? window.requestAnimationFrame(step) : 0;
  };
  miniSlideAnim = window.requestAnimationFrame(step);
}

function setFrameOffset(frame: HTMLElement, y: number): void {
  frameOffset = y;
  frame.style.translate = Math.abs(y) < 0.05 ? "" : `0 ${y.toFixed(2)}px`;
  // Defer native frame IPC by one rAF so UIKit moves in step with WKWebView's committed paint
  // instead of jumping one vsync ahead of the HTML frame.
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => syncNativePlayerFrameNow());
  } else {
    syncNativePlayerFrameNow();
  }
}

function animateFrameTo(frame: HTMLElement, target: number): void {
  if (frameAnim) {
    window.cancelAnimationFrame(frameAnim);
    frameAnim = 0;
  }
  const from = frameOffset;
  if (Math.abs(target - from) < 0.05 || reducedMotion() || typeof window.requestAnimationFrame !== "function") {
    setFrameOffset(frame, target);
    return;
  }
  const started = performance.now();
  const step = (now: number) => {
    if (!frame.isConnected) {
      frameAnim = 0;
      frameOffset = 0;
      return;
    }
    const progress = Math.min(1, (now - started) / SLIDE_MS);
    const y = from + (target - from) * easeBarSlide(progress);
    setFrameOffset(frame, progress >= 1 ? target : y);
    frameAnim = progress < 1 ? window.requestAnimationFrame(step) : 0;
  };
  frameAnim = window.requestAnimationFrame(step);
}

export function moveDockedBars(down: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tabBar = cssPx("--ios-tabbar-height");
  const frame = document.querySelector<HTMLElement>(FRAME);
  if (!down) {
    root.removeAttribute(ATTRIBUTE);
    if (!frame) {
      if (frameAnim) {
        window.cancelAnimationFrame(frameAnim);
        frameAnim = 0;
      }
      frameOffset = 0;
    } else if (frameOffset !== 0 || frameAnim !== 0) {
      animateFrameTo(frame, 0);
    }
    return;
  }
  // Without a tab bar nothing makes room, and when the native music player is active it owns the bottom offset.
  if (tabBar <= 0 || cssPx("--ios-mini-player-height") > 0) return;
  if (frame) {
    const box = frame.getBoundingClientRect();
    // Measure resting bottom without any in-flight downward slide.
    const restingBottom = box.bottom - frameOffset;
    const room = window.innerHeight - tabBar - restingBottom;
    const docked = room >= 0 && room < RESTING_PX;
    frame.toggleAttribute(DOCKED, docked);
    if (docked) {
      const drop = Math.max(0, tabBar - cssPx("--ios-safe-bottom"));
      animateFrameTo(frame, drop);
    }
  }
  root.setAttribute(ATTRIBUTE, "");
}

if (typeof window !== "undefined") {
  window.addEventListener("flow-ios-mini-player-active", () => moveDockedBars(false));
}
