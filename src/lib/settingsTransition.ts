import type { To } from "react-router-dom";

import { PAGE_PANE_ID } from "./gestures/swipeBadge";
import { IS_ADAPTIVE_LAYOUT } from "./adaptive/runtime";
import { motionMs } from "./motion";

/** On `<html>` while a Settings push runs, so usePageEnterMotion does not stack a second animation. */
const ATTRIBUTE = "data-page-push";
const FORWARD_MS = 260;
const BACK_MS = 220;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** How much of its width the native top bar slides sideways instead of rising over the status bar. */
const UNDER_SHIFT = 0.28;
/** Maximum time to wait for lazy-loaded Settings DOM before starting the slide anyway. */
const MOUNT_WAIT_MS = 800;

const isSettings = (path: string) => /^\/(?:settings|feed|sponsorblock)\/?(?:[?#]|$)/.test(path);

let activeAnim: Animation | null = null;
let activeTimer = 0;
let activeRaf = 0;

export const isPagePushRunning = () => document.documentElement.hasAttribute(ATTRIBUTE);

/** Points the page underneath moves by right now, for the native bar that lies over it; 0 without a push. */
export function runningPageShift(): number {
  if (!isPagePushRunning()) return 0;
  const root = document.documentElement;
  return root.clientWidth * UNDER_SHIFT * (root.dir === "rtl" ? 1 : -1);
}

/** Whether going from one path to the other opens Settings, leaves it, or steps between its pages. */
export function pushesPage(from: string, to: string): boolean {
  return isSettings(from) || isSettings(to);
}

const pathOf = (to: To) => (typeof to === "string" ? to : (to.pathname ?? ""));

function clearPush(): void {
  window.clearTimeout(activeTimer);
  activeTimer = 0;
  if (activeRaf) {
    window.cancelAnimationFrame(activeRaf);
    activeRaf = 0;
  }
  activeAnim?.cancel();
  activeAnim = null;
  document.documentElement.removeAttribute(ATTRIBUTE);
}

/**
 * Slides Settings pages in horizontally on the compositor without `startViewTransition` snapshots,
 * which stall for ~300 ms on iOS and misalign scrolled Settings sheets. Waits until `[data-ios-settings]`
 * is mounted before starting the slide into Settings so the animation never runs on an empty Suspense frame.
 */
export function stepWithPagePush(from: string, to: To, direction: "forward" | "back", update: () => void): void {
  const target = pathOf(to);
  if (!IS_ADAPTIVE_LAYOUT || !pushesPage(from, target) || motionMs("--motion-page") <= 0) {
    update();
    return;
  }
  clearPush();
  const root = document.documentElement;
  root.setAttribute(ATTRIBUTE, direction);
  update();

  const duration = direction === "forward" ? FORWARD_MS : BACK_MS;
  const sign = (direction === "forward" ? 1 : -1) * (root.dir === "rtl" ? -1 : 1);
  const offset = direction === "forward" ? "28%" : "18%";
  const fromOpacity = direction === "forward" ? 0 : 0.35;
  const waitForSettings = isSettings(target);
  const deadline = performance.now() + MOUNT_WAIT_MS;

  const finish = () => {
    activeAnim = null;
    if (activeRaf) {
      window.cancelAnimationFrame(activeRaf);
      activeRaf = 0;
    }
    window.clearTimeout(activeTimer);
    activeTimer = 0;
    root.removeAttribute(ATTRIBUTE);
  };

  if (typeof window.requestAnimationFrame !== "function") {
    finish();
    return;
  }

  const startSlide = () => {
    activeRaf = 0;
    const settingsEl = waitForSettings
      ? document.querySelector<HTMLElement>("[data-ios-settings], [data-ios-settings-surface]")
      : null;
    if (waitForSettings && !settingsEl && performance.now() < deadline) {
      activeRaf = window.requestAnimationFrame(startSlide);
      return;
    }
    const targetEl = settingsEl ?? document.getElementById(PAGE_PANE_ID);
    if (!targetEl || typeof targetEl.animate !== "function") {
      finish();
      return;
    }
    activeAnim = targetEl.animate(
      [
        { opacity: fromOpacity, transform: `translate3d(${sign < 0 ? "-" : ""}${offset}, 0, 0)` },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      { duration, easing: EASE },
    );
    activeAnim.onfinish = finish;
    activeAnim.oncancel = finish;
    window.clearTimeout(activeTimer);
    activeTimer = window.setTimeout(finish, duration + 120);
  };

  activeRaf = window.requestAnimationFrame(startSlide);
  activeTimer = window.setTimeout(finish, MOUNT_WAIT_MS + duration + 120);
}
