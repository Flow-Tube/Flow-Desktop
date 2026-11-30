import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ closeStream: vi.fn(), openResolvedStream: vi.fn(), reportStreamFailed: vi.fn() }));
vi.mock("../lib/api/mediaExt", () => api);
const titles = vi.hoisted(() => ({ loadProgress: vi.fn() }));
vi.mock("./useTitlesStore", () => ({ useTitlesStore: { getState: () => titles } }));
const player = vi.hoisted(() => ({ setIsPlaying: vi.fn() }));
vi.mock("./usePlayerStore", () => ({ usePlayerStore: { getState: () => player } }));

import type { OpenedStream } from "../lib/api/mediaExt";
import { useTitlePlayerStore, type TitlePlayback } from "./useTitlePlayerStore";

const opened = (token: string): OpenedStream => ({
  token,
  url: `http://127.0.0.1:1/mext/${token}?url=x`,
  kind: "hls",
  label: "720p",
  height: 720,
  audioLangs: [],
  subtitles: [],
});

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
  ranked: [0, 1, 2],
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

  it("closing ends the session and reloads the title's progress", () => {
    useTitlePlayerStore.getState().open(playback("a"));
    useTitlePlayerStore.getState().close();
    expect(api.closeStream).toHaveBeenCalledWith("a");
    expect(titles.loadProgress).toHaveBeenCalledWith("movie", 603);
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

  it("keeps volume between silent and full, and silent counts as muted", () => {
    useTitlePlayerStore.getState().setVolume(1.4);
    expect(useTitlePlayerStore.getState().volume).toBe(1);
    useTitlePlayerStore.getState().setVolume(-0.1);
    expect(useTitlePlayerStore.getState()).toMatchObject({ volume: 0, muted: true });
  });
});
