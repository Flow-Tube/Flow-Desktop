// @vitest-environment jsdom
import { createElement, act, createRef, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../playon/PlayOnButton", () => ({ PlayOnButton: () => createElement("button", { title: "Play on" }) }));
vi.mock("./PlayerSettingsMenu", () => ({ PlayerSettingsMenu: () => null, qualityLabel: () => "Auto", speedLabel: (speed: number) => `${speed}x` }));
vi.mock("../../lib/useWheelVolume", () => ({ useWheelVolume: () => () => {} }));

const { FlowPlayerControls, elapsedOrRemaining } = await import("./FlowPlayerControls");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { usePlayerStore } = await import("../../store/usePlayerStore");
const { PLAYER_BUTTON_ROWS } = await import("../../lib/playerButtons");
const { getString } = await import("../../lib/i18n/index");
const { SETTINGS, SETTING_DEFINITIONS } = await import("../../lib/settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
let root: Root;

const controls = (fullscreen = false, extra: { title?: string; showFullscreenTitle?: boolean; isPopOut?: boolean; seekTo?: (time: number) => void; onSaveFrame?: () => void; fillsWindow?: boolean; toggleFillWindow?: () => void } = {}) =>
  createElement(FlowPlayerControls, {
        containerRef: createRef<HTMLDivElement>(),
        controlsVisible: true,
        setControlsVisible: () => {},
        shouldShowControls: true,
        selectedCaptionId: "off",
        setSelectedCaptionId: () => {},
        setSelectedAudioTrackId: () => {},
        muted: false,
        setMuted: () => {},
        isFullscreen: fullscreen,
        toggleFullscreen: () => {},
        isPip: false,
        togglePictureInPicture: () => {},
        seekTo: () => {},
        togglePlay: () => {},
        stepFrame: () => {},
        onSaveFrame: () => {},
        settingsOpen: false,
        setSettingsOpen: () => {},
        isScrubbing: false,
        setIsScrubbing: () => {},
        ...extra,
      });
const render = (...args: Parameters<typeof controls>) => act(() => root.render(controls(...args)));
// Next trades its tooltip for a preview card when it has something to show, keeping its name in aria-label.
const hasButton = (title: string) => !!host.querySelector(`button[title="${title}"], button[aria-label="${title}"]`);
const setButton = (id: string, shown: boolean) => {
  const row = PLAYER_BUTTON_ROWS.find((candidate) => candidate.id === id)!;
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [row.setting]: String(shown) } }));
};

const video = { id: "first", title: "First", channelName: "A channel" };

beforeEach(() => {
  useAppSettingsStore.setState((s) => ({
    values: { ...s.values, ...Object.fromEntries(PLAYER_BUTTON_ROWS.map((row) => [row.setting, "true"])) },
  }));
  usePlayerStore.setState({ isCommentsAvailable: true, queue: [video, { ...video, id: "second" }], playlistContext: null });
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

describe("player bar buttons", () => {
  it.each([
    ["nextPrevious", "next"],
    ["queue", "queue_title"],
    ["quality", "player_menu_quality"],
    ["speed", "player_menu_speed"],
    ["captions", "player_menu_captions"],
    ["screenshot", "settings_button_screenshot"],
    ["theater", "player_theater_mode"],
    ["fillWindow", "settings_button_fill_window"],
    ["fullscreen", "player_fullscreen"],
  ] as const)("hides %s when switched off", (id, titleKey) => {
    render();
    expect(hasButton(getString(titleKey))).toBe(true);
    act(() => setButton(id, false));
    render();
    expect(hasButton(getString(titleKey))).toBe(false);
  });

  it("saves one frame per press of the screenshot button, which starts switched off", () => {
    expect(SETTING_DEFINITIONS.find((each) => each.key === SETTINGS.PLAYER_BUTTON_SCREENSHOT)?.defaultValue).toBe("false");
    const onSaveFrame = vi.fn();
    render(false, { onSaveFrame });
    act(() => host.querySelector<HTMLButtonElement>(`button[title="${getString("settings_button_screenshot")}"]`)!.click());
    expect(onSaveFrame).toHaveBeenCalledTimes(1);
  });

  it("offers Fill window outside real fullscreen, and starts it switched off", () => {
    expect(SETTING_DEFINITIONS.find((each) => each.key === SETTINGS.PLAYER_BUTTON_FILL_WINDOW)?.defaultValue).toBe("false");
    const title = getString("settings_button_fill_window");
    render(true);
    expect(hasButton(title)).toBe(false);
    render(false, { isPopOut: true });
    expect(hasButton(title)).toBe(false);
    const toggleFillWindow = vi.fn();
    render(true, { fillsWindow: true, toggleFillWindow });
    act(() => host.querySelector<HTMLButtonElement>(`button[title="${title}"]`)!.click());
    expect(toggleFillWindow).toHaveBeenCalledTimes(1);
  });

  it("previews what Next opens once Next is reached", () => {
    usePlayerStore.setState({ queue: [video, { ...video, id: "second", title: "Second" }], currentIndex: 0 });
    render();
    expect(host.textContent).not.toContain("Second");
    const next = host.querySelector<HTMLButtonElement>(`button[aria-label="${getString("next")}"]`)!;
    act(() => next.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(host.textContent).toContain("Second");
  });

  it("hides Play on and the fullscreen comments button", () => {
    render(true);
    expect(hasButton("Play on")).toBe(true);
    expect(hasButton(getString("watch_comments"))).toBe(true);
    act(() => {
      setButton("playOn", false);
      setButton("comments", false);
    });
    render(true);
    expect(hasButton("Play on")).toBe(false);
    expect(hasButton(getString("watch_comments"))).toBe(false);
  });

  it("always keeps Settings", () => {
    act(() => PLAYER_BUTTON_ROWS.forEach((row) => setButton(row.id, false)));
    render();
    expect(hasButton(getString("player_menu_settings"))).toBe(true);
  });
});

describe("small controls", () => {
  const frameStep = (on: boolean) =>
    useAppSettingsStore.setState((s) => ({ values: { ...s.values, frame_step_buttons_enabled: String(on) } }));

  it("shows frame buttons only while paused with the setting on, as the bar had none by default", () => {
    usePlayerStore.setState({ isPlaying: false });
    frameStep(false);
    render();
    expect(hasButton(getString("player_next_frame"))).toBe(false);
    act(() => frameStep(true));
    render();
    expect(hasButton(getString("player_next_frame"))).toBe(true);
    expect(hasButton(getString("player_previous_frame"))).toBe(true);
    act(() => usePlayerStore.setState({ isPlaying: true }));
    render();
    expect(hasButton(getString("player_next_frame"))).toBe(false);
    act(() => frameStep(false));
  });

  it("leaves the idle strip out while the controls show", () => {
    render();
    expect(host.querySelector(".h-\\[3px\\]")).toBeNull();
  });

  it("reads the time pill as elapsed or what is left", () => {
    expect(elapsedOrRemaining(65, 300, false)).toBe("1:05");
    expect(elapsedOrRemaining(65, 300, true)).toBe("-3:55");
    expect(elapsedOrRemaining(400, 300, true)).toBe("-0:00");
    expect(elapsedOrRemaining(65, 0, true)).toBe("1:05");
  });
});

describe("queue button", () => {
  const queueButton = () => hasButton(getString("queue_title"));

  it("is hidden for a single video with nothing queued", () => {
    usePlayerStore.setState({ queue: [video], playlistContext: null });
    render();
    expect(queueButton()).toBe(false);
  });

  it("shows once there is a queue", () => {
    render();
    expect(queueButton()).toBe(true);
  });

  it("shows for a playlist, however short", () => {
    usePlayerStore.setState({ queue: [video], playlistContext: { id: "list", title: "A list" } as never });
    render();
    expect(queueButton()).toBe(true);
  });
});

describe("autoplay switch", () => {
  const autoplay = () => host.querySelector<HTMLButtonElement>('button[role="switch"]');

  it("turns autoplay off and on from the bar", () => {
    useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.AUTOPLAY_ENABLED]: "true" } }));
    render();
    expect(autoplay()?.getAttribute("aria-checked")).toBe("true");
    act(() => autoplay()!.click());
    expect(useAppSettingsStore.getState().values[SETTINGS.AUTOPLAY_ENABLED]).toBe("false");
    expect(autoplay()?.getAttribute("aria-checked")).toBe("false");
  });

  it("can be taken off the bar", () => {
    setButton("autoplay", false);
    render();
    expect(autoplay()).toBeNull();
  });
});

describe("video title above the seek bar", () => {
  const titleShown = () => [...host.querySelectorAll("div")].some((el) => el.textContent === "A video title" && el.children.length === 0);

  it("stays off the windowed player, where the page already shows it", () => {
    render(false, { title: "A video title", showFullscreenTitle: true });
    expect(titleShown()).toBe(false);
  });

  it("shows in fullscreen with the switch on, and not with it off", () => {
    render(true, { title: "A video title", showFullscreenTitle: true });
    expect(titleShown()).toBe(true);
    render(true, { title: "A video title", showFullscreenTitle: false });
    expect(titleShown()).toBe(false);
  });

  it("stays in the pop-out window, which has no page under the video", () => {
    render(false, { title: "A video title", isPopOut: true });
    expect(titleShown()).toBe(true);
  });

  it("defaults the fullscreen switch to on", async () => {
    const { getSettingDefinition } = await import("../../lib/settings/values");
    expect(getSettingDefinition(SETTINGS.SHOW_FULLSCREEN_TITLE).defaultValue).toBe("true");
  });
});

describe("video seek bar", () => {
  it.each([{ deltaY: 100 }, { deltaX: 100 }, { deltaY: 100, shiftKey: true }])(
    "leaves wheel input %j to the watch page with trackpad gestures enabled",
    (wheel) => {
      useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.TRACKPAD_GESTURES_ENABLED]: "true" } }));
      usePlayerStore.setState({ duration: 300, currentTime: 60 });
      const seekTo = vi.fn();
      render(false, { seekTo });

      const track = host.querySelector("[data-progress-track]")!;
      const event = new WheelEvent("wheel", { ...wheel, bubbles: true, cancelable: true });
      expect(track.dispatchEvent(event)).toBe(true);
      expect(seekTo).not.toHaveBeenCalled();
    },
  );

  it("seeks by the configured step in fullscreen and scrolls after leaving fullscreen", () => {
    useAppSettingsStore.setState((s) => ({
      values: {
        ...s.values,
        [SETTINGS.TRACKPAD_GESTURES_ENABLED]: "true",
        [SETTINGS.DOUBLE_TAP_SEEK_SECONDS]: "15",
      },
    }));
    usePlayerStore.setState({ duration: 300, currentTime: 60 });
    const seekTo = vi.fn();
    render(true, { seekTo });

    const wheelTimeline = () => host.querySelector("[data-progress-track]")!.dispatchEvent(
      new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }),
    );
    expect(wheelTimeline()).toBe(false);
    expect(seekTo).toHaveBeenCalledWith(75);

    seekTo.mockClear();
    render(false, { seekTo });
    expect(wheelTimeline()).toBe(true);
    expect(seekTo).not.toHaveBeenCalled();
  });

  it("seeks by the configured step in the pop-out player, which has no page to scroll", () => {
    useAppSettingsStore.setState((s) => ({
      values: { ...s.values, [SETTINGS.TRACKPAD_GESTURES_ENABLED]: "true", [SETTINGS.DOUBLE_TAP_SEEK_SECONDS]: "10" },
    }));
    usePlayerStore.setState({ duration: 300, currentTime: 60 });
    const seekTo = vi.fn();
    render(false, { seekTo, isPopOut: true });

    const event = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    expect(host.querySelector("[data-progress-track]")!.dispatchEvent(event)).toBe(false);
    expect(seekTo).toHaveBeenCalledWith(70);
  });
});

describe("playback time", () => {
  // The controls draw the position from the media element. Reading the whole store made them
  // re-render, with every menu inside them, on each of these ticks.
  it("does not re-render the controls when the time ticks", () => {
    let commits = 0;
    act(() => root.render(createElement(Profiler, { id: "controls", onRender: () => (commits += 1) }, controls())));
    commits = 0;
    for (let tick = 1; tick <= 8; tick += 1) {
      act(() => usePlayerStore.getState().setCurrentTime(tick * 0.25));
    }
    expect(commits).toBe(0);
  });

  it("still follows the fields it shows", () => {
    let commits = 0;
    act(() => root.render(createElement(Profiler, { id: "controls", onRender: () => (commits += 1) }, controls())));
    commits = 0;
    act(() => usePlayerStore.getState().setDuration(321));
    expect(commits).toBe(1);
  });
});
