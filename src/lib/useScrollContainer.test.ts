// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScrollContainerContext, useScrollPageToTop } from "./useScrollContainer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useScrollPageToTop", () => {
  let host: HTMLDivElement;
  let root: Root;
  let toTop: () => void;

  function Probe() {
    toTop = useScrollPageToTop();
    return null;
  }

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("brings the page that scrolls back to its top", () => {
    const page = document.createElement("main");
    page.scrollTop = 900;
    act(() => root.render(createElement(ScrollContainerContext.Provider, { value: { current: page } }, createElement(Probe))));
    toTop();
    expect(page.scrollTop).toBe(0);
  });

  it("does nothing outside a page", () => {
    act(() => root.render(createElement(Probe)));
    expect(() => toTop()).not.toThrow();
  });
});
