import { describe, expect, it, vi } from "vitest";

vi.mock("./adaptive/runtime", () => ({ IS_ADAPTIVE_LAYOUT: true }));
vi.mock("./motion", () => ({ motionMs: () => 200 }));

import { isPagePushRunning, pushesPage, stepWithPagePush } from "./settingsTransition";

describe("the push into Settings", () => {
  it("is for Settings and its pages only", () => {
    expect(pushesPage("/explore", "/settings")).toBe(true);
    expect(pushesPage("/settings", "/settings")).toBe(true);
    expect(pushesPage("/settings", "/sync")).toBe(true);
    expect(pushesPage("/", "/watch/abc")).toBe(false);
    expect(pushesPage("/", "/settings/import")).toBe(false);
  });

  it("makes the step at once where the web view can't animate it", () => {
    const update = vi.fn();
    stepWithPagePush("/", "/settings", "forward", update);
    expect(update).toHaveBeenCalledOnce();
    expect(isPagePushRunning()).toBe(false);
  });

  it("marks the page while the push runs, and not longer", async () => {
    let finish = () => {};
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const start = vi.fn((run: () => unknown) => {
      void run();
      return { ready: Promise.resolve(), finished };
    });
    Object.assign(document, { startViewTransition: start });
    const update = vi.fn();
    stepWithPagePush("/settings", "/", "back", update);
    expect(update).toHaveBeenCalledOnce();
    expect(document.documentElement.getAttribute("data-page-push")).toBe("back");
    finish();
    await vi.waitFor(() => expect(isPagePushRunning()).toBe(false));
  });
});
