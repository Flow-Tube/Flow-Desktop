import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ closeStream: vi.fn(), openResolvedStream: vi.fn(), reportStreamFailed: vi.fn() }));
vi.mock("../lib/api/mediaExt", () => api);
const player = vi.hoisted(() => ({ setIsPlaying: vi.fn() }));
vi.mock("./usePlayerStore", () => ({ usePlayerStore: { getState: () => player } }));

import type { OpenedStream, RankedStream } from "../lib/api/mediaExt";
import { useTitlePlayerStore, type TitlePlayback } from "./useTitlePlayerStore";

const opened = (token: string): OpenedStream => ({
  token,
  url: `http://127.0.0.1:1/mext/${token}?url=x`,
  kind: "hls",
  label: "720p",
  height: 720,
  audioLangs: [],
  subtitles: [],
  audioTracks: [],
});

const ranked = (id: number): RankedStream => ({ id, label: `s${id}`, kind: "hls", height: 720, sizeBytes: null, audioLangs: [], subtitleLangs: [], burnedSubLangs: [], source: "x", host: null, tooHeavy: false });
const sources = (resolveId: string, ids: number[]) => ({ resolveId, streams: ids.map(ranked), external: [], done: true });

const playback = (token: string, streamId = 0): TitlePlayback => ({
  mediaId: "title:m603",
  kind: "movie",
  tmdb: 603,
  title: "The Matrix",
  detail: null,
  startAtSec: 0,
  stream: opened(token),
  resolveId: "r",
  streamId,
  sources: sources("r", [0, 1, 2]),
  tried: [],
  next: null,
  audioLang: null,
  subtitleLang: null,
});

describe("useTitlePlayerStore", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.closeStream.mockResolvedValue(undefined);
    api.reportStreamFailed.mockResolvedValue(undefined);
    useTitlePlayerStore.setState({ playing: null, fellBack: 0 });
  });

  it("pauses the YouTube player and ends the previous stream's session", () => {
    useTitlePlayerStore.getState().open(playback("a"));
    expect(player.setIsPlaying).toHaveBeenCalledWith(false);
    useTitlePlayerStore.getState().open(playback("b"));
    expect(api.closeStream).toHaveBeenCalledWith("a");
    expect(useTitlePlayerStore.getState().playing?.stream.token).toBe("b");
  });

  it("closing ends the session", () => {
    useTitlePlayerStore.getState().open(playback("a"));
    useTitlePlayerStore.getState().close();
    expect(api.closeStream).toHaveBeenCalledWith("a");
    expect(useTitlePlayerStore.getState().playing).toBeNull();
  });

  it("falls back to the next stream that opens, from the same position", async () => {
    useTitlePlayerStore.getState().open(playback("a"));
    api.openResolvedStream.mockRejectedValueOnce(new Error("expired")).mockResolvedValueOnce(opened("c"));
    expect(await useTitlePlayerStore.getState().fallback(42, "hls fragParsingError")).toBe(true);
    const now = useTitlePlayerStore.getState().playing!;
    expect([now.streamId, now.stream.token, now.startAtSec]).toEqual([2, "c", 42]);
    expect(api.reportStreamFailed.mock.calls).toEqual([["r", 0, "hls fragParsingError"], ["r", 1, "could not open"]]);
    expect(useTitlePlayerStore.getState().fellBack).toBe(1);
    // Nothing is left after the last one.
    expect(await useTitlePlayerStore.getState().fallback(50, "x")).toBe(false);
  });

  it("switches to a picked stream at the given position", async () => {
    useTitlePlayerStore.getState().open(playback("a"));
    api.openResolvedStream.mockResolvedValueOnce(opened("d"));
    await useTitlePlayerStore.getState().switchStream(2, 30);
    expect(api.openResolvedStream).toHaveBeenCalledWith("r", 2);
    expect(api.closeStream).toHaveBeenCalledWith("a");
    expect(useTitlePlayerStore.getState().playing).toMatchObject({ streamId: 2, startAtSec: 30, stream: { token: "d" } });
  });

  it("a new search replaces the fallbacks and falls back within it", async () => {
    useTitlePlayerStore.getState().open(playback("a"));
    useTitlePlayerStore.getState().setSources(sources("r2", [0, 5]));
    api.openResolvedStream.mockResolvedValueOnce(opened("e"));
    expect(await useTitlePlayerStore.getState().fallback(10, "x")).toBe(true);
    // The failed stream belongs to the old search, so stream 0 of the new one is still tried.
    expect(api.reportStreamFailed).toHaveBeenCalledWith("r", 0, "x");
    expect(api.openResolvedStream).toHaveBeenCalledWith("r2", 0);
    expect(useTitlePlayerStore.getState().playing).toMatchObject({ resolveId: "r2", streamId: 0 });
  });

  it("keeps volume between silent and full, and silent counts as muted", () => {
    useTitlePlayerStore.getState().setVolume(1.4);
    expect(useTitlePlayerStore.getState().volume).toBe(1);
    useTitlePlayerStore.getState().setVolume(-0.1);
    expect(useTitlePlayerStore.getState()).toMatchObject({ volume: 0, muted: true });
  });
});
