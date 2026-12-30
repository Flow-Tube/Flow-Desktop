import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getVideoCategory = vi.fn<(videoId: string) => Promise<string | null>>();
let settled = true;
vi.mock("../../lib/api/youtube", async (original) => ({ ...(await original<object>()), getVideoCategory }));
vi.mock("../../lib/usePlaybackSettled", () => ({ usePlaybackSettled: () => settled }));

const { WatchMetadata } = await import("./WatchMetadata");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { SETTINGS } = await import("../../lib/settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const show = (id: string, details: object | null = null) =>
  act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(WatchMetadata, {
          currentVideo: { id, title: "Title", channelName: "Channel" } as never,
          videoData: details as never,
          dearrowData: null,
          rydData: null,
        }),
      ),
    ),
  );
const setCategoryShown = (on: boolean) =>
  useAppSettingsStore.setState((state) => ({ values: { ...state.values, [SETTINGS.VIDEO_CATEGORY_ENABLED]: String(on) } }));
const categoryButton = () => host.querySelector('button[title="Category"]');

describe("WatchMetadata category", () => {
  beforeEach(() => {
    settled = true;
    getVideoCategory.mockReset().mockResolvedValue("People & Blogs");
    setCategoryShown(true);
    host = document.createElement("div");
    root = createRoot(host);
  });
  afterEach(() => act(() => root.unmount()));

  it("comes after the hashtags, in the same row", async () => {
    await show("vidcat00001", { hashtags: ["#one"] });
    expect(categoryButton()?.textContent).toBe("People & Blogs");
    expect(categoryButton()?.previousElementSibling?.textContent).toBe("#one");
  });

  it("uses the category in the details without asking again", async () => {
    await show("vidcat00002", { category: "Music" });
    expect(categoryButton()?.textContent).toBe("Music");
    expect(getVideoCategory).not.toHaveBeenCalled();
  });

  it("waits for playback to settle", async () => {
    settled = false;
    await show("vidcat00003");
    expect(getVideoCategory).not.toHaveBeenCalled();
    expect(categoryButton()).toBeNull();
  });

  it("shows and asks for nothing when switched off", async () => {
    setCategoryShown(false);
    await show("vidcat00004");
    await show("vidcat00004", { category: "Music" });
    expect(categoryButton()).toBeNull();
    expect(getVideoCategory).not.toHaveBeenCalled();
    expect(host.querySelector("h1")?.parentElement?.previousElementSibling).toBeNull();
  });

  it("shows nothing for a video without one", async () => {
    getVideoCategory.mockResolvedValue(null);
    await show("vidcat00005");
    expect(categoryButton()).toBeNull();
  });
});
