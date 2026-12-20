import { afterEach, describe, expect, it, vi } from "vitest";
import { applyScrollbars } from "./scrollbars";

describe("applyScrollbars", () => {
  afterEach(() => {
    applyScrollbars(document.documentElement, false);
    document.body.innerHTML = "";
  });

  it("marks the page while the setting is on and clears it when off", () => {
    const root = document.documentElement;
    applyScrollbars(root, true);
    expect(root.dataset.scrollbars).toBe("shown");
    applyScrollbars(root, false);
    expect(root.hasAttribute("data-scrollbars")).toBe(false);
  });

  it("marks a wide bar only while bars show", () => {
    const root = document.documentElement;
    applyScrollbars(root, true, "wide");
    expect(root.dataset.scrollbarSize).toBe("wide");
    applyScrollbars(root, true, "thin");
    expect(root.hasAttribute("data-scrollbar-size")).toBe(false);
    applyScrollbars(root, false, "wide");
    expect(root.hasAttribute("data-scrollbar-size")).toBe(false);
  });

  it("rebuilds scrollers when only the size changes, and not when nothing changes", () => {
    applyScrollbars(document.documentElement, true, "thin");
    const look = vi.spyOn(window, "getComputedStyle");
    applyScrollbars(document.documentElement, true, "thin");
    expect(look).not.toHaveBeenCalled();
    applyScrollbars(document.documentElement, true, "wide");
    expect(look).toHaveBeenCalled();
    look.mockRestore();
  });

  it("rebuilds scrollers without losing their own overflow or position", () => {
    const list = document.createElement("div");
    list.style.overflowY = "auto";
    document.body.append(list);
    list.scrollTop = 0;
    applyScrollbars(document.documentElement, true);
    expect(list.style.overflowY).toBe("auto");
    expect(list.scrollTop).toBe(0);
  });
});
