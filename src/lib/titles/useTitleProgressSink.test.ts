import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ saveTitleProgress: vi.fn() }));
vi.mock("../api/titles", () => api);

import { startPosition, type PlaybackPosition } from "./playbackPosition";
import { useTitleProgressSink } from "./useTitleProgressSink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setup(position: PlaybackPosition) {
  const video = document.createElement("video");
  const ref = { current: position };
  const onClosed = vi.fn();
  const root = createRoot(document.createElement("div"));
  function Probe() {
    useTitleProgressSink(video, "title:e1:2:1", ref, onClosed);
    return null;
  }
  act(() => root.render(createElement(Probe)));
  const hook = { unmount: () => act(() => root.unmount()) };
  return { video, ref, onClosed, hook };
}

describe("useTitleProgressSink", () => {
  beforeEach(() => {
    api.saveTitleProgress.mockReset().mockResolvedValue(false);
  });

  it("saves nothing for a stream that never reached the saved position", async () => {
    const { video, hook, onClosed } = setup({ ...startPosition(1948), durationSec: 3797 });
    video.dispatchEvent(new Event("pause"));
    hook.unmount();
    await vi.waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(api.saveTitleProgress).not.toHaveBeenCalled();
  });

  it("saves the last known place on close, after the engine detached, then reloads", async () => {
    const { hook, onClosed } = setup({ sec: 1990.4, durationSec: 3797, reached: true, played: true });
    hook.unmount();
    await vi.waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(api.saveTitleProgress).toHaveBeenCalledWith("title:e1:2:1", 1990400, 3797000);
  });
});
