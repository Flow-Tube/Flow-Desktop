import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const youtube = vi.hoisted(() => ({
  getChannelDetails: vi.fn(),
  getPlaylistDetails: vi.fn(),
  getVideoMetadata: vi.fn(),
  resolveChannelId: vi.fn(),
}));
const musicApi = vi.hoisted(() => ({
  getMusicAlbumPage: vi.fn(),
  getMusicArtistPage: vi.fn(),
  getMusicPlaylistPage: vi.fn(),
  getMusicQueue: vi.fn(),
}));
vi.mock("./api/youtube", () => youtube);
vi.mock("./api/music", () => musicApi);
vi.mock("./useMusicContent", () => ({ useMusicEnabled: () => true, musicEnabledNow: () => true }));

import { loadLinkPreview, useLinkPreview, type LinkPreviewState } from "./linkPreview";
import { parseYoutubeUrl } from "./youtubeUrl";

const link = (url: string) => parseYoutubeUrl(url)!;
const plain = (text: string | undefined) => text?.replace(/[\u2066-\u2069]/g, "");
const VIDEO = { title: "A video", channelName: "Someone", durationSeconds: 65, viewCount: 1_200_000, isLive: false };

beforeEach(() => vi.resetAllMocks());

describe("loadLinkPreview", () => {
  it("shows a video's channel, length and views", async () => {
    youtube.getVideoMetadata.mockResolvedValue(VIDEO);
    const preview = await loadLinkPreview(link("https://youtu.be/aaaaaaaaaaa"), true);
    expect(preview).toMatchObject({ title: "A video", shape: "wide" });
    for (const part of ["Open video", "Someone", "1:05", "1.2M views"]) expect(plain(preview?.line)).toContain(part);
  });

  it("asks YouTube Music for a song, and never with Show Music off", async () => {
    musicApi.getMusicQueue.mockResolvedValue({
      items: [{ type: "song", title: "Song", artists: [{ name: "Band" }], album: null, duration: 60, thumbnail: "art" }],
    });
    youtube.getVideoMetadata.mockResolvedValue(VIDEO);
    const song = link("https://music.youtube.com/watch?v=aaaaaaaaaaa");
    expect(await loadLinkPreview(song, true)).toMatchObject({ title: "Song", image: "art", shape: "square" });
    musicApi.getMusicQueue.mockClear();
    expect(await loadLinkPreview(song, false)).toMatchObject({ title: "A video", shape: "wide" });
    expect(musicApi.getMusicQueue).not.toHaveBeenCalled();
  });

  it("finds the channel behind a handle", async () => {
    youtube.resolveChannelId.mockResolvedValue("UC1");
    youtube.getChannelDetails.mockResolvedValue({ name: "Chan", handle: "@chan", avatarUrl: "pic" });
    expect(await loadLinkPreview(link("https://www.youtube.com/@chan"), true)).toMatchObject({ title: "Chan", image: "pic", shape: "circle" });
    expect(youtube.getChannelDetails).toHaveBeenCalledWith("UC1");
  });
});

describe("useLinkPreview", () => {
  let state: LinkPreviewState = null;
  const root = createRoot(document.createElement("div"));
  function Probe({ url, enabled }: { url: string; enabled: boolean }) {
    state = useLinkPreview(link(url), enabled);
    return null;
  }
  const show = (url: string, enabled = true) => act(async () => root.render(createElement(Probe, { url, enabled })));
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks nothing while it is off", async () => {
    await show("https://youtu.be/offoffoffof", false);
    await wait(1000);
    expect(state).toBeNull();
    expect(youtube.getVideoMetadata).not.toHaveBeenCalled();
  });

  it("waits for a pause, then keeps the answer", async () => {
    youtube.getVideoMetadata.mockResolvedValue(VIDEO);
    await show("https://youtu.be/bbbbbbbbbbb");
    await wait(100);
    await show("https://youtu.be/ccccccccccc");
    await wait(100);
    expect(state).toEqual({ shape: "wide", preview: null });
    await wait(200);
    expect(state?.preview?.title).toBe("A video");
    await show("https://youtu.be/offoffoffof", false);
    await show("https://youtu.be/ccccccccccc");
    expect(state?.preview?.title).toBe("A video");
    await wait(1000);
    expect(youtube.getVideoMetadata.mock.calls).toEqual([["ccccccccccc"]]);
  });

  it("falls back to the plain row when the link can't be read", async () => {
    youtube.getVideoMetadata.mockRejectedValue(new Error("private"));
    await show("https://youtu.be/ddddddddddd");
    expect(state).not.toBeNull();
    await wait(300);
    expect(state).toBeNull();
  });
});
