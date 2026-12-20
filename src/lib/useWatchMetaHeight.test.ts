import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useWatchMetaHeight, WATCH_META_HEIGHT_VAR } from "./useWatchMetaHeight";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let report: () => void = () => {};
let frames: FrameRequestCallback[] = [];
const disconnect = vi.fn();
let blockHeight = 80;

class FakeResizeObserver {
  constructor(callback: () => void) {
    report = callback;
  }
  observe() {}
  disconnect = disconnect;
}

function Probe({ enabled, videoId }: { enabled: boolean; videoId: string }) {
  const page = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  useWatchMetaHeight(block, page, enabled, videoId);
  return createElement("div", { ref: page, id: "page" }, createElement("div", { ref: block }));
}

const runFrame = () => {
  const due = frames;
  frames = [];
  act(() => due.forEach((frame) => frame(0)));
};
const written = () => (document.getElementById("page") as HTMLElement).style.getPropertyValue(WATCH_META_HEIGHT_VAR);

describe("useWatchMetaHeight", () => {
  let host: HTMLDivElement;
  let root: Root;
  const render = (enabled: boolean, videoId = "a") => act(() => root.render(createElement(Probe, { enabled, videoId })));

  beforeEach(() => {
    frames = [];
    blockHeight = 80;
    disconnect.mockClear();
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frames.splice(id - 1, 1);
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => blockHeight);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("writes the block's height a frame after it resizes", () => {
    render(true);
    act(() => report());
    expect(written()).toBe("");
    runFrame();
    expect(written()).toBe("80px");

    blockHeight = 108;
    act(() => report());
    runFrame();
    expect(written()).toBe("108px");
  });

  it("writes nothing outside the tabs layout", () => {
    render(false);
    act(() => report());
    runFrame();
    expect(written()).toBe("");
  });

  it("starts a new video from the stylesheet's guess, then measures again", () => {
    render(true, "a");
    act(() => report());
    runFrame();
    expect(written()).toBe("80px");

    render(true, "b");
    expect(written()).toBe("");
    act(() => report());
    runFrame();
    expect(written()).toBe("80px");
  });

  it("clears the height when the layout leaves tabs", () => {
    render(true);
    act(() => report());
    runFrame();
    render(false);
    expect(written()).toBe("");
    expect(disconnect).toHaveBeenCalled();
  });
});
