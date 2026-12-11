import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/clipboard", () => ({
  copyText: vi.fn(),
}));

vi.mock("../../../store/usePlayerStore", () => ({
  usePlayerStore: {
    getState: () => ({
      currentVideo: { id: "test-vid" },
      duration: 600,
    }),
  },
}));

import { PlayerGestureOverlay } from "./overlay";
import { useAppSettingsStore } from "../../../store/useAppSettingsStore";
import { SETTINGS } from "../../../lib/settings/schema";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

describe("PlayerGestureOverlay double-click vs single-click", () => {
  beforeEach(() => {
    HTMLDivElement.prototype.setPointerCapture = vi.fn();
    HTMLDivElement.prototype.releasePointerCapture = vi.fn();
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  const renderOverlay = (overrides = {}) => {
    const props = {
      videoRef: { current: null },
      isPlaying: true,
      playbackRate: 1 as const,
      currentTime: 50,
      duration: 200,
      seekFeedback: null,
      volumeFeedback: null,
      seekIntervalSeconds: 10,
      doubleClickSeek: true,
      longPressPlaybackRate: null,
      loopEnabled: false,
      setPlaybackRate: vi.fn(),
      onToggleLoop: vi.fn(),
      togglePlay: vi.fn(),
      toggleFullscreen: vi.fn(),
      togglePictureInPicture: vi.fn(),
      seekBy: vi.fn(),
      onRevealControls: vi.fn(),
      settingsOpen: false,
      onCloseSettings: vi.fn(),
      statsVisible: false,
      onToggleStats: vi.fn(),
      ...overrides,
    };

    act(() => {
      root.render(createElement(PlayerGestureOverlay, props));
    });

    const overlay = host.firstElementChild as HTMLDivElement;
    return { props, overlay };
  };

  it("shows the speed a key set in the volume pill's place", () => {
    renderOverlay({ speedFeedback: { id: 1, rate: 1.75 } });
    expect(host.querySelector('[role="status"]')?.textContent).toBe("1.75x");
  });

  it("triggers togglePlay on single click after delay", () => {
    const togglePlay = vi.fn();
    const { overlay } = renderOverlay({ togglePlay });

    act(() => {
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    });

    // Should not trigger synchronously
    expect(togglePlay).not.toHaveBeenCalled();

    // Advance timers past SINGLE_CLICK_DELAY_MS (220ms)
    act(() => {
      vi.advanceTimersByTime(230);
    });

    expect(togglePlay).toHaveBeenCalledTimes(1);
  });

  it("still toggles when the pointer leaves right after the click", () => {
    const togglePlay = vi.fn();
    const { overlay } = renderOverlay({ togglePlay });

    act(() => {
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
      overlay.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
      overlay.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(230);
    });

    expect(togglePlay).toHaveBeenCalledTimes(1);
  });

  it("undoes the toggle when a slow double click's second click comes after it fired", () => {
    const togglePlay = vi.fn();
    const seekBy = vi.fn();
    const { overlay } = renderOverlay({ togglePlay, seekBy, currentTime: 50, seekIntervalSeconds: 10 });
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    act(() => {
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 1 }));
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(togglePlay).toHaveBeenCalledTimes(1);

    act(() => {
      overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 800, clientY: 300 }));
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 2 }));
      overlay.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 2 }));
    });

    expect(togglePlay).toHaveBeenCalledTimes(2);
    expect(seekBy).toHaveBeenCalledWith(10);
  });

  it("cancels togglePlay and seeks when double-clicking on the right side", () => {
    const togglePlay = vi.fn();
    const seekBy = vi.fn();
    const { overlay } = renderOverlay({ togglePlay, seekBy, currentTime: 50, seekIntervalSeconds: 10 });

    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // First click of double-click (detail: 1)
    act(() => {
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 1 }));
    });

    expect(togglePlay).not.toHaveBeenCalled();

    // Second click starts with pointerdown before delay expires (~100ms later)
    act(() => {
      vi.advanceTimersByTime(100);
      overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 800, clientY: 300 }));
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 2 }));
      overlay.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 2 }));
    });

    // Advance time past what would have been the single click delay
    act(() => {
      vi.advanceTimersByTime(300);
    });

    // togglePlay must NOT have been called!
    expect(togglePlay).not.toHaveBeenCalled();

    // Seek forward must have been called
    expect(seekBy).toHaveBeenCalledTimes(1);
    expect(seekBy).toHaveBeenCalledWith(10);
  });

  it("cancels togglePlay and seeks when double-clicking on the left side", () => {
    const togglePlay = vi.fn();
    const seekBy = vi.fn();
    const { overlay } = renderOverlay({ togglePlay, seekBy, currentTime: 50, seekIntervalSeconds: 10 });

    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // First click
    act(() => {
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 200, clientY: 300, detail: 1 }));
    });

    // Second click + dblclick
    act(() => {
      vi.advanceTimersByTime(100);
      overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 200, clientY: 300 }));
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 200, clientY: 300, detail: 2 }));
      overlay.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: 200, clientY: 300, detail: 2 }));
    });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    // No togglePlay!
    expect(togglePlay).not.toHaveBeenCalled();

    // Seek backward
    expect(seekBy).toHaveBeenCalledTimes(1);
    expect(seekBy).toHaveBeenCalledWith(-10);
  });

  it("toggles fullscreen on the sides when double-click seek is off", () => {
    const seekBy = vi.fn();
    const toggleFullscreen = vi.fn();
    const { overlay } = renderOverlay({ seekBy, toggleFullscreen, doubleClickSeek: false });
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => {},
    });

    for (const clientX of [200, 800]) {
      act(() => {
        overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY: 300, detail: 1 }));
        vi.advanceTimersByTime(100);
        overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX, clientY: 300 }));
        overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY: 300, detail: 2 }));
        overlay.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX, clientY: 300, detail: 2 }));
      });
    }

    expect(toggleFullscreen).toHaveBeenCalledTimes(2);
    expect(seekBy).not.toHaveBeenCalled();
  });

  describe("clicks that keep adding to a seek", () => {
    const rect = { left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => {} };
    const click = (overlay: Element, clientX: number, detail: number) =>
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY: 300, detail }));
    const showing = (direction: "forward" | "backward") => ({ id: 1, direction, seconds: 10, visible: true });

    it("adds a step for the third click of a burst on a side", () => {
      const togglePlay = vi.fn();
      const seekBy = vi.fn();
      const { overlay } = renderOverlay({ togglePlay, seekBy });
      vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(rect);

      act(() => {
        click(overlay, 800, 1);
        click(overlay, 800, 2);
        overlay.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 2 }));
        click(overlay, 800, 3);
        click(overlay, 800, 4);
        overlay.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 4 }));
      });
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(seekBy).toHaveBeenCalledTimes(3);
      expect(seekBy).toHaveBeenNthCalledWith(3, 10);
      expect(togglePlay).not.toHaveBeenCalled();
    });

    it("adds a step for a single click on the side whose total is showing", () => {
      const togglePlay = vi.fn();
      const seekBy = vi.fn();
      const { overlay } = renderOverlay({ togglePlay, seekBy, seekFeedback: showing("backward") });
      vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(rect);

      act(() => click(overlay, 150, 1));
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(seekBy).toHaveBeenCalledWith(-10);
      expect(togglePlay).not.toHaveBeenCalled();
    });

    it("still toggles play for a single click on the other side or the middle", () => {
      const togglePlay = vi.fn();
      const seekBy = vi.fn();
      const { overlay } = renderOverlay({ togglePlay, seekBy, seekFeedback: showing("forward") });
      vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(rect);

      for (const clientX of [150, 500]) {
        act(() => click(overlay, clientX, 1));
        act(() => {
          vi.advanceTimersByTime(300);
        });
      }

      expect(seekBy).not.toHaveBeenCalled();
      expect(togglePlay).toHaveBeenCalledTimes(2);
    });

    it("toggles play once the total has faded", () => {
      const togglePlay = vi.fn();
      const seekBy = vi.fn();
      const { overlay } = renderOverlay({ togglePlay, seekBy, seekFeedback: { ...showing("forward"), visible: false } });
      vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(rect);

      act(() => click(overlay, 800, 1));
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(seekBy).not.toHaveBeenCalled();
      expect(togglePlay).toHaveBeenCalledTimes(1);
    });

    it("shows the running total beside the chevrons", () => {
      renderOverlay({ seekFeedback: { id: 3, direction: "forward", seconds: 30, visible: true } });
      expect(host.textContent).toContain("+30");
    });
  });

  describe("with the seek and play animations off", () => {
    const rect = { left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => {} };

    beforeEach(() => {
      useAppSettingsStore.setState({ values: { [SETTINGS.PLAYER_FEEDBACK_ANIMATIONS]: "false" } });
    });
    afterEach(() => {
      useAppSettingsStore.setState({ values: {} });
    });

    it("shows the seek total in a still pill instead of the tint", () => {
      renderOverlay({ seekFeedback: { id: 3, direction: "backward", seconds: 30, visible: true } });

      expect(host.querySelector(".animate-seek-ripple, .animate-seek-label-in")).toBeNull();
      expect(host.querySelector('[role="status"]')?.textContent).toBe("-30");
    });

    it("hides the pill once the total has faded", () => {
      renderOverlay({ seekFeedback: { id: 3, direction: "forward", seconds: 10, visible: false } });
      expect(host.querySelector('[role="status"]')).toBeNull();
    });

    it("leaves out the play and pause circle", () => {
      const togglePlay = vi.fn();
      const { overlay } = renderOverlay({ togglePlay });

      act(() => {
        overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
      });
      act(() => {
        vi.advanceTimersByTime(230);
      });

      expect(togglePlay).toHaveBeenCalledTimes(1);
      expect(host.querySelector(".animate-player-feedback")).toBeNull();
    });

    it("still adds a step for a click on the side whose total is showing", () => {
      const togglePlay = vi.fn();
      const seekBy = vi.fn();
      const { overlay } = renderOverlay({
        togglePlay,
        seekBy,
        seekFeedback: { id: 1, direction: "forward", seconds: 10, visible: true },
      });
      vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(rect);

      act(() => {
        overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 800, clientY: 300, detail: 1 }));
      });
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(seekBy).toHaveBeenCalledWith(10);
      expect(togglePlay).not.toHaveBeenCalled();
    });
  });

  it("draws the play and pause circle by default", () => {
    const { overlay } = renderOverlay();

    act(() => {
      overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    });
    act(() => {
      vi.advanceTimersByTime(230);
    });

    expect(host.querySelector(".animate-player-feedback")).not.toBeNull();
  });

  describe("dragging the mini player", () => {
    // React stops a synthetic event at the root, so past the root means the frame heard it too.
    const pressAndMove = (layer: Element, heldMs: number, onFrameMove: () => void) => {
      document.addEventListener("pointermove", onFrameMove, { once: true });
      act(() => {
        layer.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
      });
      act(() => {
        vi.advanceTimersByTime(heldMs);
      });
      act(() => {
        layer.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 130, clientY: 100 }));
      });
      document.removeEventListener("pointermove", onFrameMove);
    };

    it("cancels the long press once the press moves, and lets the frame hear the move", () => {
      const setPlaybackRate = vi.fn();
      const onFrameMove = vi.fn();
      renderOverlay({ canDragFrame: true, longPressPlaybackRate: 2, setPlaybackRate });
      pressAndMove(host.querySelector("[class*='z-[15]']")!, 100, onFrameMove);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(setPlaybackRate).not.toHaveBeenCalled();
      expect(onFrameMove).toHaveBeenCalled();
    });

    it("keeps a press that already sped up from moving the frame", () => {
      const onFrameMove = vi.fn();
      renderOverlay({ canDragFrame: true, longPressPlaybackRate: 2 });
      pressAndMove(host.querySelector("[class*='z-[15]']")!, 500, onFrameMove);
      expect(onFrameMove).not.toHaveBeenCalled();
    });

    it("doesn't toggle playback on the click that ends a drag", () => {
      const togglePlay = vi.fn();
      renderOverlay({ canDragFrame: true, togglePlay });
      const layer = host.querySelector("[class*='z-[15]']")!;
      pressAndMove(layer, 50, () => {});
      act(() => {
        layer.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, detail: 1 }));
        vi.advanceTimersByTime(1000);
      });
      expect(togglePlay).not.toHaveBeenCalled();
    });

    it("shows a grab cursor only when it can be dragged", () => {
      renderOverlay({ canDragFrame: true });
      expect(host.querySelector("[class*='z-[15]']")?.className).toContain("cursor-grab");
    });

    it("keeps the default cursor everywhere else", () => {
      renderOverlay();
      expect(host.querySelector("[class*='z-[15]']")?.className).toContain("cursor-default");
    });
  });

  describe("trackpad swipes", () => {
    const swipe = (layer: Element, deltaX: number, deltaY = 0) => {
      const event = new WheelEvent("wheel", { deltaX, deltaY, bubbles: true, cancelable: true });
      act(() => {
        layer.dispatchEvent(event);
      });
      return event;
    };

    it("moves through the video with a sideways swipe", () => {
      const seekBy = vi.fn();
      renderOverlay({ seekBy, swipeToScrub: true });
      const layer = host.querySelector("[class*='z-[15]']")!;
      Object.defineProperty(layer, "clientWidth", { value: 1000 });
      for (let step = 0; step < 5; step += 1) swipe(layer, -20);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(seekBy).toHaveBeenCalled();
      expect(seekBy.mock.calls[0]![0]).toBeLessThan(0);
    });

    it("leaves an up and down scroll to the page", () => {
      const seekBy = vi.fn();
      renderOverlay({ seekBy, swipeToScrub: true });
      const layer = host.querySelector("[class*='z-[15]']")!;
      expect(swipe(layer, 0, 40).defaultPrevented).toBe(false);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(seekBy).not.toHaveBeenCalled();
    });
  });

  describe("Ctrl and the wheel", () => {
    const ctrlWheel = (layer: Element) => {
      const event = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        layer.dispatchEvent(event);
      });
      return event;
    };

    it("changes the volume when the plain wheel zooms", () => {
      const onWheelVolume = vi.fn();
      renderOverlay({ onWheelVolume, wheelAction: "zoom" });
      const event = ctrlWheel(host.querySelector("[class*='z-[15]']")!);
      expect(onWheelVolume).toHaveBeenCalledWith(-1);
      expect(event.defaultPrevented).toBe(true);
    });

    it("leaves the volume alone when the plain wheel changes it", () => {
      const onWheelVolume = vi.fn();
      renderOverlay({ onWheelVolume, wheelAction: "volume" });
      ctrlWheel(host.querySelector("[class*='z-[15]']")!);
      expect(onWheelVolume).not.toHaveBeenCalled();
    });
  });

  describe("another player", () => {
    it("shows its own right-click menu instead of the YouTube one", () => {
      const action = vi.fn();
      const { overlay } = renderOverlay({ menuGroups: () => [[{ label: "Switch source", icon: null, action }]] });
      act(() => {
        overlay.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
      });
      const labels = Array.from(host.querySelectorAll("button")).map((button) => button.textContent);
      expect(labels).toEqual(["Switch source"]);
    });

    it("says when its right-click menu opens", () => {
      const onContextMenuChange = vi.fn();
      const { overlay } = renderOverlay({ menuGroups: () => [], onContextMenuChange });
      act(() => {
        overlay.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      });
      expect(onContextMenuChange).toHaveBeenLastCalledWith(true);
    });

    it("moves through the video by its own length", () => {
      const seekBy = vi.fn();
      renderOverlay({ seekBy, swipeToScrub: true, clock: () => ({ currentTime: 0, duration: 6000 }) });
      const layer = host.querySelector("[class*='z-[15]']")!;
      Object.defineProperty(layer, "clientWidth", { value: 1000 });
      for (let step = 0; step < 5; step += 1) {
        act(() => {
          layer.dispatchEvent(new WheelEvent("wheel", { deltaX: -20, bubbles: true, cancelable: true }));
        });
      }
      act(() => {
        vi.advanceTimersByTime(200);
      });
      // 6000 s over a 1000 px swipe is 2 s a pixel, ten times the YouTube store's 600 s.
      expect(seekBy.mock.calls[0]![0]).toBeLessThan(-100);
    });
  });
});
