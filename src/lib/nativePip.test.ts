import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ active: false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve()) }));
vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "ios" }));
vi.mock("./nativePlayer", () => ({ toggleNativePlayerPip: vi.fn(() => Promise.resolve(true)) }));
vi.mock("./nativeVideoFacade", () => ({ isNativePlayerActive: () => native.active }));

type Hooks = { __flowAutoPip: () => void; __flowAutoPipBackground: () => void; __flowAutoPipActive: () => void };
const hooks = window as unknown as Hooks;

describe("Picture in Picture of the page's video when the app is left", () => {
  const ask = vi.fn();
  let mode: string;
  let paused: boolean;

  beforeEach(async () => {
    vi.useFakeTimers();
    ask.mockReset();
    native.active = false;
    mode = "inline";
    paused = false;
    Object.defineProperty(HTMLVideoElement.prototype, "webkitSetPresentationMode", { configurable: true, value: ask });
    document.body.innerHTML = '<div id="flow-player-root"><video></video></div>';
    Object.defineProperties(document.querySelector("video")!, {
      webkitPresentationMode: { get: () => mode },
      paused: { get: () => paused },
      readyState: { value: 4 },
    });
    await import("./nativePip");
  });

  afterEach(() => {
    hooks.__flowAutoPipActive();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("asks again while the window has not opened, three times at most", () => {
    hooks.__flowAutoPip();
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200);
    expect(ask).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    hooks.__flowAutoPipBackground();
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it("stops asking once the video floats", () => {
    hooks.__flowAutoPip();
    mode = "picture-in-picture";
    vi.advanceTimersByTime(1000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the app is back", () => hooks.__flowAutoPipActive()],
    ["the video was paused", () => void (paused = true)],
    ["the native player took over", () => void (native.active = true)],
  ])("does not ask again when %s", (_, happen) => {
    hooks.__flowAutoPip();
    happen();
    vi.advanceTimersByTime(1000);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
