import { describe, expect, it } from "vitest";

import { endScreenElementBox, parseHiddenChannels, pictureBox, visibleEndScreenElements } from "./endScreen";
import type { EndScreenElement } from "../../types/video";

const card = (overrides: Partial<EndScreenElement> = {}): EndScreenElement => ({
  style: "video",
  left: 0.5,
  top: 0.25,
  width: 0.25,
  aspectRatio: 16 / 9,
  startMs: 10_000,
  endMs: 30_000,
  title: "Next video",
  isSubscribe: false,
  target: { kind: "video", videoId: "FKPw0JcmFrE", startSeconds: null },
  ...overrides,
});

describe("visibleEndScreenElements", () => {
  it("shows each card from its start up to, not at, its end", () => {
    const early = card({ startMs: 5_000, endMs: 20_000 });
    const late = card({ startMs: 10_000, endMs: 30_000 });
    expect(visibleEndScreenElements([early, late], 4_999)).toEqual([]);
    expect(visibleEndScreenElements([early, late], 10_000)).toEqual([early, late]);
    expect(visibleEndScreenElements([early, late], 20_000)).toEqual([late]);
    expect(visibleEndScreenElements([early, late], 30_000)).toEqual([]);
  });
});

describe("pictureBox", () => {
  it("is the whole frame when the video fills it", () => {
    expect(pictureBox(1280, 720, 1920, 1080, "fit")).toEqual({ left: 0, top: 0, width: 1280, height: 720 });
  });

  it("sits between the bars of a 4:3 video under Fit and covers the frame under Fill", () => {
    expect(pictureBox(1280, 720, 640, 480, "fit")).toEqual({ left: 160, top: 0, width: 960, height: 720 });
    expect(pictureBox(1280, 720, 640, 480, "fill")).toEqual({ left: 0, top: 0, width: 1280, height: 720 });
  });

  it("runs past the frame under Zoom", () => {
    expect(pictureBox(1280, 720, 640, 480, "zoom")).toEqual({ left: 0, top: -120, width: 1280, height: 960 });
  });

  it("is unknown until the frame has a size", () => {
    expect(pictureBox(0, 0, 1920, 1080, "fit")).toBeNull();
  });
});

describe("endScreenElementBox", () => {
  it("places a card by fractions of the picture and keeps its own shape", () => {
    const box = endScreenElementBox(card(), { left: 160, top: 0, width: 960, height: 720 });
    expect(box.left).toBe(640);
    expect(box.top).toBe(180);
    expect(box.width).toBe(240);
    expect(box.height).toBeCloseTo(135);
  });
});

describe("parseHiddenChannels", () => {
  it("reads the saved list and treats a damaged one as empty", () => {
    expect(parseHiddenChannels('["UCa","",3,"UCb"]')).toEqual(["UCa", "UCb"]);
    expect(parseHiddenChannels("{")).toEqual([]);
    expect(parseHiddenChannels('{"UCa":true}')).toEqual([]);
    expect(parseHiddenChannels(undefined)).toEqual([]);
  });
});
