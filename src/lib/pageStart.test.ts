import { beforeEach, describe, expect, it } from "vitest";

import { leavePageAt, pagePlace, pageStart, setPageSource } from "./pageStart";

let run = 0;
let source = "";
const element = (currentTime: number, readyState: number) => ({ currentTime, readyState }) as HTMLVideoElement;

beforeEach(() => {
  source = `video-${(run += 1)}`;
  setPageSource(source, "v", 404);
});

describe("where the native player takes over", () => {
  it("is the saved position while the page's element still says 0:00", () => {
    expect(pagePlace(element(0, 0))).toBe(404);
  });

  it("is a place sought before the media loaded", () => {
    pageStart.sought(source, "v", 900);
    expect(pagePlace(element(0, 0))).toBe(900);
    expect(pageStart.pending(source, 404)).toBe(900);
  });

  it("is a place sought while the video's links were still being fetched", () => {
    setPageSource("", "v", 0);
    pageStart.sought("", "v", 900);
    setPageSource(source, "v", 404);
    expect(pagePlace(element(0, 0))).toBe(900);

    setPageSource("", "v", 0);
    pageStart.sought("", "v", 900);
    setPageSource(`${source}-other`, "w", 30);
    expect(pagePlace(element(0, 0))).toBe(30);
  });

  it("is where the element is once it went there, however far that is by then", () => {
    pageStart.arrived(source);
    pageStart.sought(source, "v", 520);
    expect(pagePlace(element(521, 4))).toBe(521);
  });

  it("starts over with the next video", () => {
    pageStart.arrived(source);
    setPageSource(`${source}-next`, "w", 30);
    expect(pagePlace(element(0, 0))).toBe(30);
  });

  it("starts over when the same video is opened again", () => {
    pageStart.arrived(source);
    setPageSource("", "v", 0);
    setPageSource(source, "v", 700);
    expect(pagePlace(element(0, 0))).toBe(700);
  });
});

describe("handing the video back to the page", () => {
  it("leaves a loaded element there", () => {
    const video = element(0, 4);
    leavePageAt(video, 600);
    expect(video.currentTime).toBe(600);
    expect(pageStart.pending(source, 404)).toBeNull();
  });

  it("has one that never loaded go there instead of to the saved position", () => {
    leavePageAt(element(0, 0), 600);
    expect(pageStart.pending(source, 404)).toBe(600);
  });
});
