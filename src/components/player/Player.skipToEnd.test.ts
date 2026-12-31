import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { seekToTime } from "../../lib/playerSeek";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { Player } from "./Player";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  Channel: class {},
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../../lib/streamResolution", () => ({ prefetchStreamInfo: () => {}, primeStreamInfo: () => {} }));

const DURATION = 100;
/** Lets renders and the timers they start run in turn, however long each takes on a busy machine. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 2));
};

let position = 0;
let paused = true;
let seeks: number[] = [];
let root: Root;
let host: HTMLDivElement;
const onEnded = vi.fn();
const onTimeUpdate = vi.fn();

const element = () => host.querySelector("video")!;
const playTo = async (time: number) => {
  position = time;
  element().dispatchEvent(new Event("timeupdate"));
  await settle();
};
const outro = (start: number, end: number) =>
  usePlayerStore.getState().setSponsorBlockSegments([{ UUID: "o", category: "outro", segment: [start, end] }]);
const outroAction = (action: "skip" | "skip_button") =>
  useSettingsStore.setState((state) => ({
    sponsorBlockEnabled: true,
    sponsorBlockActions: { ...state.sponsorBlockActions, outro: action },
  }));

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  position = 0;
  paused = true;
  onEnded.mockReset();
  onTimeUpdate.mockReset();
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, "duration", "get").mockReturnValue(DURATION);
  vi.spyOn(media, "readyState", "get").mockReturnValue(4);
  vi.spyOn(media, "paused", "get").mockImplementation(() => paused);
  vi.spyOn(media, "currentTime", "get").mockImplementation(() => position);
  vi.spyOn(media, "currentTime", "set").mockImplementation((time) => {
    seeks.push(time);
    position = time;
  });
  vi.spyOn(media, "load").mockImplementation(() => {});
  vi.spyOn(media, "pause").mockImplementation(function (this: HTMLMediaElement) {
    if (paused) return;
    paused = true;
    setTimeout(() => this.dispatchEvent(new Event("pause")), 0);
  });
  vi.spyOn(media, "play").mockImplementation(function (this: HTMLMediaElement) {
    if (paused) {
      paused = false;
      setTimeout(() => {
        this.dispatchEvent(new Event("play"));
        this.dispatchEvent(new Event("playing"));
      }, 0);
    }
    return Promise.resolve();
  });
  usePlayerStore.getState().setQueue([{ id: "a", title: "a", channelName: "c", durationSeconds: DURATION }], 0);
  outroAction("skip");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  root.render(
    createElement(
      MemoryRouter,
      null,
      createElement(Player, {
        src: "http://127.0.0.1/a.mp4",
        sourceVideoId: "a",
        title: "a",
        sourceMode: "direct",
        onEnded,
        onTimeUpdate,
      }),
    ),
  );
  await vi.waitFor(() => expect(usePlayerStore.getState().playbackStartedVideoId).toBe("a"), { timeout: 8_000 });
  await settle();
  seeks = [];
});

afterEach(() => {
  root.unmount();
  host.remove();
  usePlayerStore.setState({ repeatMode: "none" });
  usePlayerStore.getState().setSponsorBlockSegments([]);
  usePlayerStore.getState().clearQueue();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a skipped segment that reaches the end of the video", () => {
  it("ends the video once, without seeking or starting again", async () => {
    outro(90, 99.9);
    await settle();
    await playTo(90.2);
    await playTo(90.2);

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(seeks).toEqual([]);
    expect(paused).toBe(true);
    expect(onTimeUpdate).toHaveBeenLastCalledWith(DURATION, DURATION);
    expect(usePlayerStore.getState().currentTime).toBe(DURATION);
  });

  it("starts from the beginning when Play is pressed after that", async () => {
    outro(90, 99.9);
    await settle();
    await playTo(90.2);
    usePlayerStore.getState().setIsPlaying(false);
    await settle();
    usePlayerStore.getState().setIsPlaying(true);
    await settle();

    expect(seeks).toEqual([0]);
    expect(paused).toBe(false);
  });

  it("goes back to the start and plays on with Loop", async () => {
    usePlayerStore.setState({ repeatMode: "one" });
    outro(90, 99.9);
    await settle();
    await playTo(90.2);

    expect(seeks).toEqual([0]);
    expect(paused).toBe(false);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("leaves the next video playing when the queue moves on", async () => {
    usePlayerStore.setState((state) => ({
      queue: [...state.queue, { id: "b", title: "b", channelName: "c", durationSeconds: DURATION }],
    }));
    onEnded.mockImplementation(() => usePlayerStore.getState().playNext(true));
    outro(90, 99.9);
    await settle();
    await playTo(90.2);

    expect(usePlayerStore.getState().currentVideo?.id).toBe("b");
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it("ends the video when a seek lands in it", async () => {
    outro(90, 99.9);
    await settle();
    seekToTime(95);
    await settle();

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(seeks).toEqual([]);
  });

  it("ends the video from the Skip button", async () => {
    outroAction("skip_button");
    outro(90, 99.9);
    await settle();
    await playTo(92);
    expect(onEnded).not.toHaveBeenCalled();
    const button = [...host.querySelectorAll("button")].find((item) => /^skip /i.test(item.textContent ?? ""));
    button!.click();
    await settle();

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(seeks).toEqual([]);
  });

  it("still seeks past a segment with video left after it", async () => {
    outro(50, 60);
    await settle();
    await playTo(50.1);

    expect(seeks).toEqual([60]);
    expect(onEnded).not.toHaveBeenCalled();
    expect(paused).toBe(false);
  });
});
