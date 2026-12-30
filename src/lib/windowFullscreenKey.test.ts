import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./diagnostics", () => ({ logToBackend: vi.fn(() => Promise.resolve()) }));

import { usePlayerStore, videoFillsWindow } from "../store/usePlayerStore";
import { useWindowFullscreenStore } from "../store/useWindowFullscreenStore";
import { appShortcut } from "./shortcuts/appCommands";
import { createWindowFullscreenController } from "./windowFullscreen";
import { noteWindowFullscreen, playerWindowFullscreen, toggleWindowFullscreen } from "./windowFullscreenKey";

const key = (k: string, mods: { ctrlKey?: boolean; metaKey?: boolean } = {}) => ({ key: k, code: "", shiftKey: false, ...mods });

describe("F11", () => {
  beforeEach(() => {
    useWindowFullscreenStore.setState({ appFullscreen: false });
    usePlayerStore.getState().setIsVideoFullscreen(false);
  });

  it("is the window fullscreen key, and Ctrl+Cmd+F on macOS", () => {
    expect(appShortcut(key("F11"), false)).toEqual({ kind: "window-fullscreen" });
    expect(appShortcut(key("f", { ctrlKey: true, metaKey: true }), true)).toEqual({ kind: "window-fullscreen" });
  });

  it("makes the window fullscreen and back", async () => {
    const apply = vi.fn(() => Promise.resolve());
    await toggleWindowFullscreen(apply);
    expect(apply).toHaveBeenLastCalledWith(true);
    expect(useWindowFullscreenStore.getState().appFullscreen).toBe(true);
    await toggleWindowFullscreen(apply);
    expect(apply).toHaveBeenLastCalledWith(false);
    expect(useWindowFullscreenStore.getState().appFullscreen).toBe(false);
  });

  it("goes back when the window refuses", async () => {
    await toggleWindowFullscreen(() => Promise.reject(new Error("no")));
    expect(useWindowFullscreenStore.getState().appFullscreen).toBe(false);
  });

  it("takes a fullscreen video out with the window", async () => {
    useWindowFullscreenStore.setState({ appFullscreen: true });
    usePlayerStore.getState().setIsVideoFullscreen(true);
    const apply = vi.fn(() => Promise.resolve());
    await toggleWindowFullscreen(apply);
    expect(usePlayerStore.getState().isVideoFullscreen).toBe(false);
    expect(apply).toHaveBeenCalledWith(false);
  });

  it("leaves a video that only fills the window where it is", async () => {
    useWindowFullscreenStore.setState({ appFullscreen: true });
    usePlayerStore.getState().setVideoFillsWindow(true);
    await toggleWindowFullscreen(vi.fn(() => Promise.resolve()));
    expect(videoFillsWindow(usePlayerStore.getState())).toBe(true);
  });

  it("forgets the choice when the window leaves fullscreen some other way", () => {
    useWindowFullscreenStore.setState({ appFullscreen: true });
    noteWindowFullscreen(true);
    expect(useWindowFullscreenStore.getState().appFullscreen).toBe(true);
    noteWindowFullscreen(false);
    expect(useWindowFullscreenStore.getState().appFullscreen).toBe(false);
  });
});

describe("a video in a window made fullscreen with F11", () => {
  beforeEach(() => useWindowFullscreenStore.setState({ appFullscreen: false }));

  it("asks the player for its own fullscreen only when the window isn't", () => {
    expect(playerWindowFullscreen(false)).toBe(false);
    expect(playerWindowFullscreen(true)).toBe(true);
    useWindowFullscreenStore.setState({ appFullscreen: true });
    expect(playerWindowFullscreen(false)).toBe(true);
  });

  it("leaves the window fullscreen when the video goes in and out", async () => {
    const native = vi.fn(() => Promise.resolve());
    const controller = createWindowFullscreenController(native);
    await toggleWindowFullscreen(() => Promise.resolve());
    controller.noteNativeFullscreen(true);
    await controller.sync(playerWindowFullscreen(true));
    await controller.sync(playerWindowFullscreen(false));
    expect(native).not.toHaveBeenCalled();
  });

  it("restores a windowed window when the video leaves fullscreen", async () => {
    const native = vi.fn(() => Promise.resolve());
    const controller = createWindowFullscreenController(native);
    await controller.sync(playerWindowFullscreen(true));
    await controller.sync(playerWindowFullscreen(false));
    expect(native.mock.calls).toEqual([[true], [false]]);
  });
});
