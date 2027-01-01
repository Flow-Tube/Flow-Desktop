import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ResumePoster } from "./ResumePoster";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let video: HTMLVideoElement;
const state = (readyState: number, seeking: boolean) => {
  Object.defineProperty(video, "readyState", { configurable: true, value: readyState });
  Object.defineProperty(video, "seeking", { configurable: true, value: seeking });
};
const fire = (name: string) => act(() => void video.dispatchEvent(new Event(name)));
const render = (sourceReady: boolean) =>
  act(() => root.render(createElement(ResumePoster, { poster: "https://example.test/t.jpg", videoRef: { current: video }, sourceReady })));
const shown = () => host.querySelector("img") !== null;

beforeEach(() => {
  host = document.createElement("div");
  video = document.createElement("video");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it("stays until the frame at the saved position is there", () => {
  state(0, false);
  render(true);
  expect(shown()).toBe(true);
  state(2, true);
  fire("loadeddata");
  expect(shown()).toBe(true);
  state(2, false);
  fire("seeked");
  expect(shown()).toBe(false);
});

it("ignores the picture the previous video left in the element", () => {
  state(4, false);
  render(false);
  fire("seeked");
  render(true);
  expect(shown()).toBe(true);
  fire("loadeddata");
  expect(shown()).toBe(false);
});

it("does not cover a picture that is already drawn", () => {
  state(4, false);
  render(true);
  expect(shown()).toBe(false);
});
