import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SongItem } from "../types/music";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMusicQueue = vi.fn();
vi.mock("./api/music", () => ({ getMusicQueue: (ids: string[]) => getMusicQueue(ids) }));

const { useTrackDuration } = await import("./trackDuration");

let nextId = 0;
const song = (duration: number | null = null, id = `len${String(nextId++).padStart(8, "0")}`) =>
  ({ id, videoId: id, title: id, artists: [], duration }) as unknown as SongItem;

describe("useTrackDuration", () => {
  let host: HTMLDivElement;
  let root: Root;

  function Row({ track }: { track: SongItem }) {
    const ref = useRef<HTMLSpanElement>(null);
    return createElement("span", { ref }, String(useTrackDuration(track, ref)));
  }
  const render = (tracks: SongItem[]) =>
    act(() => root.render(tracks.map((track) => createElement(Row, { key: track.id, track }))));
  const settle = () => act(() => vi.advanceTimersByTimeAsync(500));
  const shown = () => [...host.children].map((row) => row.textContent);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    // Without an observer every row counts as near.
    vi.stubGlobal("IntersectionObserver", undefined);
    getMusicQueue.mockImplementation(async (ids: string[]) => ({ items: ids.map((id) => song(200, id)) }));
    host = document.createElement("div");
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps a length the list already has", async () => {
    render([song(123)]);
    await settle();
    expect(shown()).toEqual(["123"]);
    expect(getMusicQueue).not.toHaveBeenCalled();
  });

  it("fills a whole list with one request, and never asks for a song twice", async () => {
    const tracks = [song(), song(), song()];
    render(tracks);
    await settle();
    expect(shown()).toEqual(["200", "200", "200"]);
    expect(getMusicQueue).toHaveBeenCalledExactlyOnceWith(tracks.map((track) => track.id));

    render([]);
    render(tracks);
    await settle();
    expect(shown()).toEqual(["200", "200", "200"]);
    expect(getMusicQueue).toHaveBeenCalledTimes(1);
  });

  it("splits a long list", async () => {
    render(Array.from({ length: 70 }, () => song()));
    await settle();
    expect(getMusicQueue.mock.calls.map(([ids]) => ids.length)).toEqual([50, 20]);
  });

  it("leaves local files alone, and a failed request asks again later", async () => {
    render([song(null, "local:1")]);
    await settle();
    expect(getMusicQueue).not.toHaveBeenCalled();

    vi.spyOn(console, "warn").mockImplementation(() => {});
    getMusicQueue.mockRejectedValueOnce(new Error("offline"));
    const track = song();
    render([track]);
    await settle();
    expect(shown()).toEqual(["null"]);
    render([]);
    render([track]);
    await settle();
    expect(shown()).toEqual(["200"]);
  });
});
