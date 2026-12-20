import { act, createElement, Profiler, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SETTINGS } from "../../lib/settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useHoverPreviewStore } from "../../store/useHoverPreviewStore";
import { useWatchProgressStore } from "../../store/useWatchProgressStore";
import { useFeedActionsStore } from "../../store/useFeedActionsStore";
import type { VideoSummary } from "../../types/video";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getOriginalTitle = vi.fn();
const getDeArrowOverride = vi.fn();
vi.mock("../../lib/api/youtube", async (original) => ({
  ...(await original<typeof import("../../lib/api/youtube")>()),
  getOriginalTitle: (videoId: string) => getOriginalTitle(videoId),
}));
vi.mock("../../lib/api/foss", async (original) => ({
  ...(await original<typeof import("../../lib/api/foss")>()),
  getDeArrowOverride: (videoId: string) => getDeArrowOverride(videoId),
}));

const { VideoCard } = await import("./VideoCard");

const LISTED = "Wednesday news in 10 minutes";
const ORIGINAL = "Las noticias del miércoles en 10 minutos";
const DEARROW = "Wednesday's news, summarised";

const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });

// The title caches live for the session by design, so each test uses its own id.
let nextId = 0;
const freshId = () => `vcd${String(nextId++).padStart(8, "0")}`;

class FakeObserver {
  static instances: FakeObserver[] = [];
  targets = new Set<Element>();
  private callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeObserver.instances.push(this);
  }
  observe(target: Element) { this.targets.add(target); }
  unobserve(target: Element) { this.targets.delete(target); }
  disconnect() { this.targets.clear(); }
  reportAll(isIntersecting: boolean) {
    for (const target of this.targets) {
      this.callback([{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
  }
}

function setOriginalTitles(enabled: boolean) {
  useAppSettingsStore.setState({
    values: { ...useAppSettingsStore.getState().values, [SETTINGS.ORIGINAL_TITLES]: String(enabled) },
  });
}

describe("VideoCard title", () => {
  let host: HTMLDivElement;
  let root: Root;

  const render = (id: string) =>
    act(() =>
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(VideoCard, {
            video: { id, title: LISTED, channelName: "RTVE" } as VideoSummary,
            onPlay: vi.fn(),
          }),
        ),
      ),
    );
  const comesNearScreen = async () => {
    const observer = FakeObserver.instances.find((instance) => instance.targets.size > 0)!;
    act(() => observer.reportAll(true));
    act(() => { vi.advanceTimersByTime(200); });
    await flush();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    FakeObserver.instances = [];
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    getOriginalTitle.mockResolvedValue(ORIGINAL);
    getDeArrowOverride.mockResolvedValue(null);
    useSettingsStore.setState({ dearrowEnabled: true });
    setOriginalTitles(true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setOriginalTitles(false);
  });

  it("shows the listed title and asks for nothing while switched off", async () => {
    setOriginalTitles(false);
    useSettingsStore.setState({ dearrowEnabled: false });
    render(freshId());
    await flush();

    expect(host.textContent).toContain(LISTED);
    expect(getOriginalTitle).not.toHaveBeenCalled();
    expect(getDeArrowOverride).not.toHaveBeenCalled();
    // The card is still watched, for its pictures, and coming near asks for nothing.
    await comesNearScreen();
    expect(getOriginalTitle).not.toHaveBeenCalled();
    expect(getDeArrowOverride).not.toHaveBeenCalled();
  });

  it("decodes its thumbnail in the background the first time, then with the frame that shows it", async () => {
    useSettingsStore.setState({ dearrowEnabled: false });
    let finishDecode!: () => void;
    const decode = vi.fn(() => new Promise<void>((resolve) => { finishDecode = resolve; }));
    const original = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = decode;
    try {
      render(freshId());
      await flush();
      const thumbnail = () => host.querySelector<HTMLImageElement>(".aspect-video img")!;
      expect(thumbnail().getAttribute("decoding")).toBe("async");

      act(() => { thumbnail().dispatchEvent(new Event("load")); });
      expect(decode).toHaveBeenCalledOnce();
      expect(thumbnail().getAttribute("decoding")).toBe("async");

      await act(async () => { finishDecode(); await Promise.resolve(); });
      expect(thumbnail().getAttribute("decoding")).toBe("sync");
    } finally {
      HTMLImageElement.prototype.decode = original;
    }
  });

  it("leaves its pictures lazy while far off, and loads them at once when it nears the screen", async () => {
    useSettingsStore.setState({ dearrowEnabled: false });
    render(freshId());
    await flush();
    const thumbnail = () => host.querySelector<HTMLImageElement>(".aspect-video img")!;
    expect(thumbnail().getAttribute("loading")).toBe("lazy");

    await comesNearScreen();
    expect(thumbnail().getAttribute("loading")).toBe("eager");
  });

  it("keeps the listed title and asks for nothing while off screen", async () => {
    render(freshId());
    await flush();

    expect(host.textContent).toContain(LISTED);
    expect(getOriginalTitle).not.toHaveBeenCalled();
    expect(getDeArrowOverride).not.toHaveBeenCalled();
  });

  it("shows the original title once near the screen", async () => {
    const id = freshId();
    render(id);
    await flush();
    await comesNearScreen();
    await comesNearScreen();

    expect(getOriginalTitle).toHaveBeenCalledExactlyOnceWith(id);
    expect(host.textContent).toContain(ORIGINAL);
    expect(host.textContent).not.toContain(LISTED);
  });

  it("puts the title it shows in the hover tooltip", async () => {
    render(freshId());
    await flush();
    expect(host.querySelector("h3")?.getAttribute("title")).toBe(LISTED);
    await comesNearScreen();
    await comesNearScreen();
    expect(host.querySelector("h3")?.getAttribute("title")).toBe(ORIGINAL);
  });

  it("keeps the listed title when there is no original to be had", async () => {
    getOriginalTitle.mockResolvedValue(null);
    render(freshId());
    await flush();
    await comesNearScreen();
    await comesNearScreen();

    expect(host.textContent).toContain(LISTED);
  });

  it("shows a DeArrow title ahead of the original, without asking for the original", async () => {
    getDeArrowOverride.mockResolvedValue({ title: DEARROW, thumbnailUrl: null });
    const id = freshId();
    render(id);
    await flush();
    expect(getDeArrowOverride).not.toHaveBeenCalled();
    await comesNearScreen();

    expect(getDeArrowOverride).toHaveBeenCalledExactlyOnceWith(id);
    expect(host.textContent).toContain(DEARROW);
    expect(host.textContent).not.toContain(ORIGINAL);
    expect(getOriginalTitle).not.toHaveBeenCalled();
  });

  it("shows DeArrow's thumbnail, and YouTube's own when it fails to load", async () => {
    const id = freshId();
    const dearrow = `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${id}&time=42`;
    getDeArrowOverride.mockResolvedValue({ title: null, thumbnailUrl: dearrow, hasThumbnailEntry: true, randomTime: null, videoDuration: null });
    render(id);
    await flush();
    await comesNearScreen();

    const thumbnail = () => host.querySelector<HTMLImageElement>(".aspect-video img")!;
    expect(thumbnail().getAttribute("src")).toBe(dearrow);
    act(() => { thumbnail().dispatchEvent(new Event("error")); });
    expect(thumbnail().getAttribute("src")).toMatch(new RegExp(`i\\.ytimg\\.com/vi_webp/${id}/(mq2|hq2|sd2|maxres2)\\.webp`));
  });

  it("places DeArrow's frame by the card's length, with YouTube's frame standing in when it fails", async () => {
    const id = freshId();
    getDeArrowOverride.mockResolvedValue({ title: null, thumbnailUrl: null, hasThumbnailEntry: false, randomTime: 0.5, videoDuration: null });
    act(() =>
      root.render(
        createElement(MemoryRouter, null,
          createElement(VideoCard, {
            video: { id, title: LISTED, channelName: "RTVE", durationSeconds: 300 } as VideoSummary,
            onPlay: vi.fn(),
          })),
      ),
    );
    await flush();
    await comesNearScreen();

    const thumbnail = () => host.querySelector<HTMLImageElement>(".aspect-video img")!;
    expect(thumbnail().getAttribute("src")).toBe(`https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${id}&time=150`);
    act(() => { thumbnail().dispatchEvent(new Event("error")); });
    expect(thumbnail().getAttribute("src")).toMatch(/\/(mq2|hq2|sd2|maxres2)\.webp$/);
  });

  it("with thumbnails only, waits for DeArrow and then shows a frame, never the uploader's thumbnail", async () => {
    useAppSettingsStore.setState({
      values: { ...useAppSettingsStore.getState().values, [SETTINGS.DEARROW_THUMBNAILS_ONLY]: "true", [SETTINGS.DEARROW_RANDOM_FRAME]: "false" },
    });
    try {
      const id = freshId();
      getDeArrowOverride.mockResolvedValue({ title: null, thumbnailUrl: null, hasThumbnailEntry: false, randomTime: null, videoDuration: null });
      render(id);
      await flush();
      expect(host.querySelector(".aspect-video img")).toBeNull();

      await comesNearScreen();
      const src = host.querySelector<HTMLImageElement>(".aspect-video img")!.getAttribute("src");
      expect(src).toMatch(new RegExp(`/${id}/(mq2|hq2|sd2|maxres2)\\.webp$`));
    } finally {
      useAppSettingsStore.setState({
        values: { ...useAppSettingsStore.getState().values, [SETTINGS.DEARROW_THUMBNAILS_ONLY]: "false", [SETTINGS.DEARROW_RANDOM_FRAME]: "true" },
      });
    }
  });

  it("still shows the original when DeArrow can't be reached", async () => {
    getDeArrowOverride.mockRejectedValue(new Error("offline"));
    render(freshId());
    await flush();
    await comesNearScreen();
    await comesNearScreen();

    expect(host.textContent).toContain(ORIGINAL);
  });

  it("shows the original when DeArrow is on but has no title for the video", async () => {
    render(freshId());
    await flush();
    await comesNearScreen();
    // The original is only asked for after DeArrow has answered.
    await comesNearScreen();

    expect(host.textContent).toContain(ORIGINAL);
  });
});

describe("VideoCard on other libraries", () => {
  let host: HTMLDivElement;
  let root: Root;

  const render = (props: Partial<ComponentProps<typeof VideoCard>> & { video: VideoSummary }) =>
    act(() =>
      root.render(createElement(MemoryRouter, null, createElement(VideoCard, { onPlay: vi.fn(), ...props }))),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    useSettingsStore.setState({ dearrowEnabled: true });
    setOriginalTitles(true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    setOriginalTitles(false);
  });

  it("never asks a service about a file on this computer", async () => {
    render({ video: { id: "local_0000000000000001", title: "My film", channelName: "Movies" } });
    await flush();
    expect(getDeArrowOverride).not.toHaveBeenCalled();
    expect(getOriginalTitle).not.toHaveBeenCalled();
    expect(host.textContent).toContain("My film");
  });

  it("draws what it is given over the thumbnail", () => {
    render({
      video: { id: freshId(), title: "Saving", channelName: "A channel" },
      thumbnailOverlay: createElement("span", { "data-testid": "overlay" }, "42%"),
    });
    expect(host.querySelector(".aspect-video [data-testid=overlay]")?.textContent).toBe("42%");
  });

  it("marks Not interested and Don't recommend as dangerous, without the channel name", () => {
    render({ video: { id: freshId(), title: "A video", channelName: "Some Channel", channelId: "UCsome" } });
    act(() => {
      host.querySelector(".video-card")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 1, clientY: 1 }));
    });
    const row = (label: string) =>
      [...document.body.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === label);
    expect(row("Not interested")?.className).toContain("text-chrome-red-400");
    expect(row("Don't recommend this channel")?.className).toContain("text-chrome-red-400");
  });

  it("offers More like this on videos but not on songs, which never teach the video engine", () => {
    const rows = (channelName: string) => {
      render({ video: { id: freshId(), title: "A video", channelName, channelId: "UCsome" } });
      act(() => {
        host.querySelector(".video-card")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 1, clientY: 1 }));
      });
      const labels = [...document.body.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
      act(() => (document.activeElement as HTMLElement | null)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      return labels;
    };
    expect(rows("Some Channel")).toContain("More like this");
    const songRows = rows("Some Artist - Topic");
    expect(songRows).toContain("Not interested");
    expect(songRows).not.toContain("More like this");
  });

  it("uses the menu it is given in place of its own", () => {
    const onSelect = vi.fn();
    render({
      video: { id: freshId(), title: "A file", channelName: "Movies" },
      menuActions: [{ id: "own", label: "Only this", icon: null, group: "library", onSelect }],
    });
    act(() => {
      host.querySelector(".video-card")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 1, clientY: 1 }));
    });
    const menu = document.body.textContent ?? "";
    expect(menu).toContain("Only this");
    expect(menu).not.toContain("Not interested");
  });
});


describe("VideoCard hover previews", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    useAppSettingsStore.setState({
      values: { ...useAppSettingsStore.getState().values, [SETTINGS.VIDEO_HOVER_PREVIEW_MODE]: "frames" },
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    useHoverPreviewStore.setState({ activeVideoId: null });
  });

  it("doesn't re-render cards when another card's preview starts or stops", () => {
    const commits = new Map<string, number>();
    const onRender = (id: string) => commits.set(id, (commits.get(id) ?? 0) + 1);
    const card = (id: string) =>
      createElement(Profiler, { id, onRender },
        createElement(VideoCard, { video: { id, title: id, channelName: "A channel" } as VideoSummary, onPlay: vi.fn() }));
    act(() => root.render(createElement(MemoryRouter, null, card("vcdhover0001"), card("vcdhover0002"))));
    const before = new Map(commits);

    act(() => useHoverPreviewStore.setState({ activeVideoId: "vcdhover0001" }));
    act(() => useHoverPreviewStore.setState({ activeVideoId: null }));

    expect(commits).toEqual(before);
  });
});

describe("VideoCard watch progress", () => {
  let host: HTMLDivElement;
  let root: Root;

  const render = (props: Partial<ComponentProps<typeof VideoCard>> & { video: VideoSummary }) =>
    act(() =>
      root.render(createElement(MemoryRouter, null, createElement(VideoCard, { onPlay: vi.fn(), ...props }))),
    );
  const barWidth = () =>
    (host.querySelector(".h-\\[3px\\] > div") as HTMLElement | null)?.style.width ?? null;
  const watched = (videoId: string, watchedSeconds: number, totalSeconds = 600) =>
    act(() =>
      useWatchProgressStore.getState().apply({ kind: "record", videoId, watchedSeconds, totalSeconds, skipped: false }),
    );
  const setShowProgress = (on: boolean) =>
    useAppSettingsStore.setState({
      values: { ...useAppSettingsStore.getState().values, [SETTINGS.SHOW_WATCH_PROGRESS]: String(on) },
    });

  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    useWatchProgressStore.setState({ progress: new Map() });
    useFeedActionsStore.setState({ watchedVideoIds: new Set() });
    setShowProgress(true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it.each(["grid", "list", "compact"] as const)("shows how far a video was watched in the %s layout", (variant) => {
    const id = freshId();
    watched(id, 258);
    render({ variant: variant === "grid" ? undefined : variant, video: { id, title: "A video", channelName: "A channel", durationSeconds: 600 } });
    expect(barWidth()).toBe("43%");
  });

  it("draws nothing for a video not watched, and follows playback as it goes", () => {
    const id = freshId();
    render({ video: { id, title: "A video", channelName: "A channel" } });
    expect(barWidth()).toBeNull();
    watched(id, 300);
    expect(barWidth()).toBe("50%");
    watched(id, 560);
    expect(barWidth()).toBe("100%");
  });

  it("fills a video marked as watched", () => {
    const id = freshId();
    useFeedActionsStore.setState({ watchedVideoIds: new Set([id]) });
    render({ video: { id, title: "A video", channelName: "A channel" } });
    expect(barWidth()).toBe("100%");
  });

  it("hides the bar with the switch off, except on History", () => {
    const id = freshId();
    watched(id, 300);
    setShowProgress(false);
    render({ video: { id, title: "A video", channelName: "A channel" } });
    expect(barWidth()).toBeNull();
    render({ variant: "history", video: { id, title: "A video", channelName: "A channel", watchProgressPercent: 50 } });
    expect(barWidth()).toBe("50%");
  });

  it("leaves Shorts, live videos and a download's own overlay alone", () => {
    const short = freshId();
    const live = freshId();
    const downloading = freshId();
    for (const id of [short, live, downloading]) watched(id, 300);
    render({ video: { id: short, title: "A Short", channelName: "A channel", isShort: true } });
    expect(barWidth()).toBeNull();
    render({ video: { id: live, title: "Live", channelName: "A channel", isLive: true } });
    expect(barWidth()).toBeNull();
    render({
      video: { id: downloading, title: "Saving", channelName: "A channel" },
      thumbnailOverlay: createElement("div", null, "42%"),
    });
    expect(barWidth()).toBeNull();
  });
});
