// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { setMediaSpeed } from "./setMediaSpeed";

it("sets the speed a load goes back to as well as the current one", () => {
  const video = document.createElement("video");
  setMediaSpeed(video, 1.5);
  expect([video.defaultPlaybackRate, video.playbackRate]).toEqual([1.5, 1.5]);
});

it("writes nothing when the speed is already set", () => {
  const video = document.createElement("video");
  setMediaSpeed(video, 1.5);
  const rate = vi.spyOn(video, "playbackRate", "set");
  const defaultRate = vi.spyOn(video, "defaultPlaybackRate", "set");
  setMediaSpeed(video, 1.5);
  expect(rate).not.toHaveBeenCalled();
  expect(defaultRate).not.toHaveBeenCalled();
});
