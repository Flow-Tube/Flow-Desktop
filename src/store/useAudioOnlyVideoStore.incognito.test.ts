import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, addWatchRecord } = vi.hoisted(() => ({
  invoke: vi.fn(async (): Promise<unknown> => ({ durationSeconds: 100 })),
  addWatchRecord: vi.fn(async (_record: { videoId: string }, _options?: unknown) => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, convertFileSrc: (path: string) => path, isTauri: () => false, Channel: class {} }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../lib/api/db", async (original) => ({ ...(await original<typeof import("../lib/api/db")>()), addWatchRecord }));
vi.mock("../lib/api/youtube", async (original) => ({
  ...(await original<typeof import("../lib/api/youtube")>()),
  getRelatedVideos: vi.fn(async () => ({ items: [] })),
}));
vi.mock("../lib/iosAudioOnlySponsorBlock", () => ({
  clearListeningSegments: vi.fn(),
  loadListeningSegments: vi.fn(async () => []),
  sendListeningSegments: vi.fn(async () => {}),
}));

import type { VideoSummary } from "../types/video";
import { toVideoTarget, useAudioOnlyVideoStore } from "./useAudioOnlyVideoStore";
import { usePlayerStore } from "./usePlayerStore";
import { isPrivatePlay, startPlay, usePrivatePlayStore } from "./usePrivatePlayStore";

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c", durationSeconds: 100 });
const listening = () => useAudioOnlyVideoStore.getState();
const recorded = () => addWatchRecord.mock.calls.map(([record]) => record.videoId);
const hear = (seconds: number) => {
  useAudioOnlyVideoStore.setState({ time: seconds, duration: 100 });
  listening().pause();
};

describe("listening to a video played incognito", () => {
  beforeEach(() => {
    listening().stop();
    usePrivatePlayStore.setState({ video: { ids: [], continues: false }, music: { ids: [], continues: false } });
    addWatchRecord.mockClear();
  });

  it("saves nothing after the switch to sound, nor for what follows", async () => {
    startPlay("video", true, () => usePlayerStore.getState().setQueue([video("secret"), video("next")], 0));
    await listening().switchCurrentVideoToAudioOnly();
    hear(40);
    await listening().next();
    hear(40);
    expect(listening().video?.videoId).toBe("next");
    expect(recorded()).toEqual([]);
  });

  it("stays incognito on the way back to the picture", async () => {
    startPlay("video", true, () => usePlayerStore.getState().setQueue([video("secret")], 0));
    await listening().switchCurrentVideoToAudioOnly();
    usePlayerStore.setState({ currentVideo: null });
    listening().returnToVideo();
    expect(usePlayerStore.getState().currentVideo?.id).toBe("secret");
    expect(isPrivatePlay("video", "secret")).toBe(true);
  });

  it("records a video started afterwards", async () => {
    startPlay("video", true, () => usePlayerStore.getState().setQueue([video("secret")], 0));
    await listening().switchCurrentVideoToAudioOnly();
    await listening().playVideoAudioOnly(toVideoTarget(video("open")));
    hear(40);
    expect(recorded()).toEqual(["open"]);
  });
});
