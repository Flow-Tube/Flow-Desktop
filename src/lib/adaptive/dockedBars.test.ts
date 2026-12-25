import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { moveDockedBars } from "./dockedBars";

const root = document.documentElement;
const frameAt = (bottom: number) => {
  const frame = document.createElement("div");
  frame.setAttribute("data-flow-player-frame", "");
  frame.getBoundingClientRect = () => ({ bottom }) as DOMRect;
  document.body.append(frame);
  return frame;
};

describe("the page's own bars above the tab bar", () => {
  beforeEach(() => {
    window.innerHeight = 800;
    root.style.setProperty("--ios-tabbar-height", "90px");
  });
  afterEach(() => {
    moveDockedBars(false);
    root.removeAttribute("style");
    document.body.innerHTML = "";
  });

  it("go down with it and come back", () => {
    moveDockedBars(true);
    expect(root.hasAttribute("data-bars-down")).toBe(true);
    moveDockedBars(false);
    expect(root.hasAttribute("data-bars-down")).toBe(false);
  });

  it("take the floating video along only from the bottom", () => {
    const low = frameAt(702);
    moveDockedBars(true);
    expect(low.hasAttribute("data-docked-bar")).toBe(true);
    low.remove();
    const high = frameAt(300);
    moveDockedBars(true);
    expect(high.hasAttribute("data-docked-bar")).toBe(false);
  });

  it("stay where the native music player or no tab bar places them", () => {
    root.style.setProperty("--ios-mini-player-height", "150px");
    moveDockedBars(true);
    expect(root.hasAttribute("data-bars-down")).toBe(false);
    root.removeAttribute("style");
    moveDockedBars(true);
    expect(root.hasAttribute("data-bars-down")).toBe(false);
  });
});
