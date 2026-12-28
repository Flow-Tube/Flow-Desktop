import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/tabs/usePageScrollMemory", () => ({
  LIST_SCROLL_SCOPE: "list",
  usePageScrollMemory: () => {},
}));

vi.mock("../video/VideoCard", () => ({
  VideoCard: ({ video, showDragHandle }: { video: { title: string }; showDragHandle?: boolean }) =>
    createElement("div", { "data-video": video.title, "data-drag-handle": String(Boolean(showDragHandle)) }),
}));

import { PlaylistSortableList } from "./PlaylistSortableList";
import type { VideoSummary } from "../../types/video";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const videos: VideoSummary[] = [
  {
    id: "v1",
    title: "First video",
    channelName: "Channel",
    channelId: "c1",
    thumbnailUrl: "",
    durationSeconds: 120,
  },
];

describe("PlaylistSortableList", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const render = (reorderable: boolean) =>
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(PlaylistSortableList, {
            videos,
            displayVideos: videos,
            reorderable,
            sortOrder: "manual",
            sortOptions: ["manual"],
            onSortChange: vi.fn(),
            searchQuery: "",
            onSearchChange: vi.fn(),
            onReorder: vi.fn(),
            onPlay: vi.fn(),
            selecting: false,
            selectedIds: new Set<string>(),
            onToggleSelected: vi.fn(),
            onStartSelecting: vi.fn(),
          }),
        ),
      );
    });

  it("hides drag handles when the playlist is not reorderable", () => {
    render(false);
    const card = host.querySelector('[data-video="First video"]');
    expect(card?.getAttribute("data-drag-handle")).toBe("false");
  });

  it("shows drag handles when the playlist is reorderable in manual order", () => {
    render(true);
    const card = host.querySelector('[data-video="First video"]');
    expect(card?.getAttribute("data-drag-handle")).toBe("true");
  });
});
