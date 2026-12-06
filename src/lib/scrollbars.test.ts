import { afterEach, describe, expect, it } from "vitest";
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
