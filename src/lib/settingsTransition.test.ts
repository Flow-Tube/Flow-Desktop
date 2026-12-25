import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./adaptive/runtime", () => ({ IS_ADAPTIVE_LAYOUT: true }));
vi.mock("./motion", () => ({ motionMs: () => 200 }));

import { isPagePushRunning, pushesPage, stepWithPagePush } from "./settingsTransition";

describe("the push into Settings", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("data-page-push");
  });

  it("is for Settings and its pages only", () => {
    expect(pushesPage("/explore", "/settings")).toBe(true);
    expect(pushesPage("/settings", "/settings")).toBe(true);
    expect(pushesPage("/settings", "/sync")).toBe(true);
    expect(pushesPage("/", "/watch/abc")).toBe(false);
    expect(pushesPage("/", "/settings/import")).toBe(false);
  });

  it("makes the step at once when the route is not Settings", () => {
    const update = vi.fn();
    stepWithPagePush("/", "/explore", "forward", update);
    expect(update).toHaveBeenCalledOnce();
    expect(isPagePushRunning()).toBe(false);
  });

  it("animates the page pane while the push runs, and clears the mark when finished", async () => {
    const pane = document.createElement("main");
    pane.id = "flow-page-pane";
    const fakeAnim = { onfinish: null as (() => void) | null, oncancel: null as (() => void) | null, cancel: vi.fn() };
    const animate = vi.fn(() => fakeAnim as unknown as Animation);
    pane.animate = animate;
    document.body.append(pane);

    const update = vi.fn();
    stepWithPagePush("/settings", "/", "back", update);
    expect(update).toHaveBeenCalledOnce();
    expect(document.documentElement.getAttribute("data-page-push")).toBe("back");
    await vi.waitFor(() => expect(animate).toHaveBeenCalledOnce());
    fakeAnim.onfinish?.();
    expect(isPagePushRunning()).toBe(false);
  });
});
