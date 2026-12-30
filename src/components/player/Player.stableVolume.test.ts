import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SETTINGS } from "../../lib/settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import type { AudioTrack } from "../../types/video";
import { Player } from "./Player";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  Channel: class {},
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../../lib/streamResolution", () => ({
  readStreamInfoEntry: () => null,
  prefetchStreamInfo: () => {},
  primeStreamInfo: () => {},
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const copy = (id: string, isStable: boolean): AudioTrack => ({
  id, label: id, localUrl: `http://127.0.0.1/${id}`, isDefault: id.startsWith("en"), available: true, isStable, mimeType: "audio/mp4",
});
const both = (id: string): AudioTrack => ({ ...copy(id, false), otherVolume: { ...copy(id, true), id: `${id}-other-volume`, localUrl: `http://127.0.0.1/${id}-stable` } });
const videoOnly = { id: "v", qualityLabel: "1080p", localUrl: "http://127.0.0.1/a.mp4", hasAudio: false, isVideoOnly: true, isPlayable: true, isDefault: true, height: 1080, mimeType: "video/mp4" };

let root: Root;
let host: HTMLDivElement;
const playing = () => host.querySelector("audio")?.getAttribute("src")?.split("/").pop();
const show = async (audioTracks: AudioTrack[]) => {
  root.render(createElement(MemoryRouter, null, createElement(Player, {
    src: "http://127.0.0.1/a.mp4", sourceVideoId: "a", title: "a", sourceMode: "direct",
    qualities: [videoOnly] as never, selectedQualityId: "v", audioTracks,
  })));
  await settle();
};
const setting = async (on: boolean) => {
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.STABLE_VOLUME_ENABLED]: String(on) } }));
  await settle();
};
const choose = async (videoId: string, on: boolean) => {
  usePlayerStore.getState().setStableVolumeChoice(videoId, on);
  await settle();
};

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, "load").mockImplementation(() => {});
  vi.spyOn(media, "pause").mockImplementation(() => {});
  vi.spyOn(media, "play").mockImplementation(async () => {});
  vi.spyOn(media, "canPlayType").mockReturnValue("probably");
  usePlayerStore.setState({ stableVolumeChoice: null });
  usePlayerStore.getState().setQueue([{ id: "a", title: "a", channelName: "c", durationSeconds: 100 }], 0);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await setting(false);
});

afterEach(() => {
  root.unmount();
  host.remove();
  usePlayerStore.getState().clearQueue();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Stable Volume for one video", () => {
  it("changes the audio of the playing video and follows the setting otherwise", async () => {
    await show([both("en")]);
    expect(playing()).toBe("en");
    await choose("a", true);
    expect(playing()).toBe("en-stable");
    await choose("another video", true);
    expect(playing()).toBe("en");
    await setting(true);
    expect(playing()).toBe("en-stable");
    await choose("a", false);
    expect(playing()).toBe("en");
  });

  it("keeps the only copy where the video has one", async () => {
    await show([copy("en", false)]);
    await choose("a", true);
    expect(playing()).toBe("en");
  });
});
