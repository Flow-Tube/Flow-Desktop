import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SETTINGS } from "../lib/settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { Watch } from "./Watch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../lib/useDownloads", () => ({
  useDownloadedVideoRecord: () => null,
  downloadRecordToVideo: vi.fn(),
}));

vi.mock("../lib/useWatchVideoDetails", () => ({
  useWatchVideoDetails: () => null,
}));

vi.mock("../lib/usePlaybackSettled", () => ({
  usePlaybackSettled: () => false,
}));

vi.mock("../lib/useRelatedLane", () => ({
  useRelatedLane: () => ({ items: [] }),
}));

vi.mock("../lib/useUnseenFilter", () => ({
  useUnseenFilter: (items: unknown[]) => items,
}));

vi.mock("../store/useSubscriptionStore", () => ({
  useSubscriptionStore: (selector?: (s: { loadSubscriptions: () => void }) => unknown) => {
    const state = { loadSubscriptions: () => {} };
    return selector ? selector(state) : state;
  },
}));

vi.mock("../store/useSettingsStore", () => ({
  useSettingsStore: () => ({ loadSettings: () => {} }),
}));

vi.mock("../store/useFeedActionsStore", () => ({
  useFeedHiddenFilter: () => () => false,
}));

vi.mock("../components/watch", () => ({
  WatchLayout: ({ player }: { player: unknown }) => player,
  WatchMetadata: () => null,
  DescriptionCard: () => null,
  RelatedVideos: () => null,
  WatchPageSkeleton: () => null,
  WatchErrorState: () => null,
}));

vi.mock("../components/watch/WatchPlayerSlot", () => ({
  WatchPlayerSlot: () => null,
}));

vi.mock("../components/watch/WatchSidePanels", () => ({
  WatchSidePanels: () => null,
}));

vi.mock("../components/localMedia/LocalWatchMetadata", () => ({
  LocalWatchMetadata: () => null,
}));

vi.mock("../components/note/WatchNote", () => ({
  WatchNote: () => null,
}));

let host: HTMLDivElement;
let root: Root;

describe("Watch cold open with start_videos_paused", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    useAppSettingsStore.setState({ loaded: false, values: { [SETTINGS.START_VIDEOS_PAUSED]: "false" } });
    usePlayerStore.setState({ currentVideo: null, queue: [], currentIndex: -1, isPlaying: false, startPausedVideoId: null });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("waits for app settings before starting playback so new windows honor start_videos_paused", () => {
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/watch/vid-123"] },
          createElement(Routes, null, createElement(Route, { path: "/watch/:videoId", element: createElement(Watch) })),
        ),
      );
    });

    expect(usePlayerStore.getState().currentVideo).toBeNull();

    act(() => {
      useAppSettingsStore.getState().hydrateSettings({ [SETTINGS.START_VIDEOS_PAUSED]: "true" });
    });

    expect(usePlayerStore.getState()).toMatchObject({
      currentVideo: { id: "vid-123" },
      isPlaying: false,
      startPausedVideoId: "vid-123",
    });
  });
});
