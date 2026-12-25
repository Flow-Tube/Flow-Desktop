import { flushSync } from "react-dom";
import type { To } from "react-router-dom";

import { IS_ADAPTIVE_LAYOUT } from "./adaptive/runtime";
import { motionMs } from "./motion";

/** On `<html>` while one page pushes the other away; App.css draws it and usePageEnterMotion stays still. */
const ATTRIBUTE = "data-page-push";
/** How long the first visit may take to load the Settings page before it slides in without its content. */
const CONTENT_WAIT_MS = 400;
const CONTENT_POLL_MS = 16;

/** How much of its width the page underneath moves by, as `--page-push-shift` in App.css. */
const UNDER_SHIFT = 0.28;

const isSettings = (path: string) => /^\/settings\/?(?:[?#]|$)/.test(path);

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

async function settingsShown(): Promise<void> {
  const deadline = Date.now() + CONTENT_WAIT_MS;
  while (!document.querySelector("[data-ios-settings]") && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CONTENT_POLL_MS));
  }
}

/**
 * Settings covers the whole screen, bars included, so it comes in from the side and leaves that way, like
 * a page of the system's. `update` makes the step; without View Transitions (before iOS 18) or with less
 * motion it is made as any other.
 */
export function stepWithPagePush(from: string, to: To, direction: "forward" | "back", update: () => void): void {
  const target = pathOf(to);
  if (
    !IS_ADAPTIVE_LAYOUT
    || !pushesPage(from, target)
    || typeof document.startViewTransition !== "function"
    || motionMs("--motion-page") <= 0
    || isPagePushRunning()
  ) {
    update();
    return;
  }
  const root = document.documentElement;
  root.setAttribute(ATTRIBUTE, direction);
  const transition = document.startViewTransition(async () => {
    flushSync(update);
    if (isSettings(target)) await settingsShown();
  });
  void transition.ready.catch(() => {});
  void transition.finished.catch(() => {}).finally(() => root.removeAttribute(ATTRIBUTE));
}
