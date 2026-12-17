// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getVideoEndScreen = vi.fn();
vi.mock("./api/youtube", () => ({ getVideoEndScreen: (...args: unknown[]) => getVideoEndScreen(...args) }));
const { useEndScreen } = await import("./useEndScreen");
const { useAppSettingsStore } = await import("../store/useAppSettingsStore");
const { usePlayerStore } = await import("../store/usePlayerStore");
const { SETTINGS } = await import("./settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const END_SCREEN = { elements: [] };
let result: ReturnType<typeof useEndScreen>;
let root: Root;
function Probe({ skip = false }: { skip?: boolean }) {
  result = useEndScreen("v", "UCchannel", skip);
  return null;
}
const setValues = (values: Record<string, string>) =>
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, ...values } }));

beforeEach(() => {
  getVideoEndScreen.mockReset();
  getVideoEndScreen.mockResolvedValue(END_SCREEN);
  usePlayerStore.setState({ playbackStartedVideoId: "v" });
  setValues({ [SETTINGS.SHOW_END_SCREENS]: "true", [SETTINGS.END_SCREEN_HIDDEN_CHANNELS]: "[]" });
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  useAppSettingsStore.setState({ values: {} });
});

describe("useEndScreen", () => {
  it("asks for nothing with Show end screens off, the default", async () => {
    useAppSettingsStore.setState({ values: {} });
    await act(async () => root.render(createElement(Probe)));
    expect(getVideoEndScreen).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it("waits for playback, then returns the end screen", async () => {
    usePlayerStore.setState({ playbackStartedVideoId: null });
    await act(async () => root.render(createElement(Probe)));
    expect(getVideoEndScreen).not.toHaveBeenCalled();
    await act(async () => usePlayerStore.setState({ playbackStartedVideoId: "v" }));
    expect(getVideoEndScreen).toHaveBeenCalledWith("v");
    expect(result).toBe(END_SCREEN);
  });

  it("asks for nothing when the player skips it, such as for a live stream", async () => {
    await act(async () => root.render(createElement(Probe, { skip: true })));
    expect(getVideoEndScreen).not.toHaveBeenCalled();
  });

  it("hides the end screen at once when its channel is hidden", async () => {
    await act(async () => root.render(createElement(Probe)));
    expect(result).toBe(END_SCREEN);
    await act(async () => setValues({ [SETTINGS.END_SCREEN_HIDDEN_CHANNELS]: '["UCchannel"]' }));
    expect(result).toBeNull();
  });

  it("shows nothing when YouTube doesn't answer", async () => {
    getVideoEndScreen.mockRejectedValue(new Error("offline"));
    await act(async () => root.render(createElement(Probe)));
    expect(result).toBeNull();
  });
});
