// @vitest-environment jsdom
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getLocalCover = vi.fn();
const getLocalStream = vi.fn();
const saveLocalFrame = vi.fn();
vi.mock("../api/localMedia", () => ({
  getLocalCover: (id: string) => getLocalCover(id),
  getLocalStream: (id: string) => getLocalStream(id),
  saveLocalFrame: (id: string, frame: string) => saveLocalFrame(id, frame),
}));
const grabVideoFrame = vi.fn();
vi.mock("./videoFrame", () => ({ grabVideoFrame: (url: string) => grabVideoFrame(url) }));

const { coverOf, useLocalCover } = await import("./useLocalCover");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stream = { url: "http://127.0.0.1:1/stream/t", videoCodec: "", audioCodec: "" };

/** Lets a test decide when an element comes near the screen. */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  callback: IntersectionObserverCallback;
  target: Element | null = null;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.target = target;
  }

  unobserve() {}

  disconnect() {}

  comeNear() {
    const target = this.target;
    if (!target) return;
    this.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

function CoverProbe({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const cover = useLocalCover(id, ref, true);
  return createElement("div", { ref, "data-cover": cover ?? "" });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("coverOf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLocalStream.mockResolvedValue(stream);
  });

  it("uses the file's own picture without touching the video", async () => {
    getLocalCover.mockResolvedValue("cover-url");
    await expect(coverOf("own", true)).resolves.toBe("cover-url");
    expect(grabVideoFrame).not.toHaveBeenCalled();
  });

  it("takes a frame once from a video with no picture, and keeps it", async () => {
    getLocalCover.mockResolvedValue(null);
    grabVideoFrame.mockResolvedValue("base64");
    saveLocalFrame.mockResolvedValue("frame-url");
    await expect(coverOf("bare", true)).resolves.toBe("frame-url");
    await expect(coverOf("bare", true)).resolves.toBe("frame-url");
    expect(grabVideoFrame).toHaveBeenCalledTimes(1);
    expect(saveLocalFrame).toHaveBeenCalledWith("bare", "base64");
  });

  it("leaves a song without a picture alone", async () => {
    getLocalCover.mockResolvedValue(null);
    await expect(coverOf("song", false)).resolves.toBeNull();
    expect(getLocalStream).not.toHaveBeenCalled();
  });

  it("stays blank for a video the webview can't decode", async () => {
    getLocalCover.mockResolvedValue(null);
    grabVideoFrame.mockResolvedValue(null);
    await expect(coverOf("undecodable", true)).resolves.toBeNull();
    expect(saveLocalFrame).not.toHaveBeenCalled();
  });

  it("stays blank when asking fails", async () => {
    getLocalCover.mockRejectedValue(new Error("gone"));
    await expect(coverOf("failed", true)).resolves.toBeNull();
  });
});

describe("useLocalCover", () => {
  const LOCAL_ID = "local_0123456789abcdef";
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
    FakeIntersectionObserver.instances = [];
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("loads a queued local file's cover once it nears the screen", async () => {
    getLocalCover.mockResolvedValue("queued-cover");
    act(() => root.render(createElement(CoverProbe, { id: LOCAL_ID })));
    await act(() => wait(0));
    expect(getLocalCover).not.toHaveBeenCalled();

    act(() => FakeIntersectionObserver.instances[0].comeNear());
    await act(() => wait(200));

    expect(getLocalCover).toHaveBeenCalledWith(LOCAL_ID);
    expect(host.firstElementChild?.getAttribute("data-cover")).toBe("queued-cover");
  });

  it("leaves a YouTube video in the queue to its own thumbnail", async () => {
    act(() => root.render(createElement(CoverProbe, { id: "dQw4w9WgXcQ" })));
    await act(() => wait(0));
    act(() => FakeIntersectionObserver.instances[0]?.comeNear());
    await act(() => wait(200));

    expect(getLocalCover).not.toHaveBeenCalled();
    expect(host.firstElementChild?.getAttribute("data-cover")).toBe("");
  });
});
