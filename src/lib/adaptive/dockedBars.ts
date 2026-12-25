/**
 * The page's own bars above the tab bar (Continue watching, audio only, a video playing elsewhere) and the
 * floating video go down with it while someone scrolls, as the native music player does. App.css moves what
 * carries `data-docked-bar`; the video's frame carries it only while it rests at the bottom.
 */
const ATTRIBUTE = "data-bars-down";
const FRAME = "[data-flow-player-frame]";
const DOCKED = "data-docked-bar";
/** A frame that ends this close above the tab bar rests on it. */
const RESTING_PX = 40;

const cssPx = (name: string) => Number.parseFloat(document.documentElement.style.getPropertyValue(name)) || 0;

export function moveDockedBars(down: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tabBar = cssPx("--ios-tabbar-height");
  if (!down) {
    root.removeAttribute(ATTRIBUTE);
    return;
  }
  // Without a tab bar nothing makes room, and above the native music player the bars follow its height.
  if (tabBar <= 0 || cssPx("--ios-mini-player-height") > tabBar) return;
  const frame = document.querySelector<HTMLElement>(FRAME);
  if (frame) {
    const box = frame.getBoundingClientRect();
    const room = window.innerHeight - tabBar - box.bottom;
    frame.toggleAttribute(DOCKED, room >= 0 && room < RESTING_PX);
  }
  root.setAttribute(ATTRIBUTE, "");
}
