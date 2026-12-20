// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getString } from "../../lib/i18n/index";
import { useSleepTimerStore } from "../../store/useSleepTimerStore";
import { SleepTimerPanel } from "./SleepTimerPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
let root: Root;

beforeEach(() => {
  document.body.append(host);
  root = createRoot(host);
  useSleepTimerStore.getState().cancel();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useSleepTimerStore.getState().cancel();
});

describe("SleepTimerPanel", () => {
  it("shows time tiles and End of song, and song tiles under By songs, in the music menu", () => {
    const onDone = vi.fn();
    act(() => root.render(createElement(SleepTimerPanel, { tone: "music", onDone })));

    expect(host.textContent).toContain(getString("sleep_timer_minutes", 15));
    expect(host.textContent).toContain(getString("sleep_timer_end_of_song"));

    const songsTab = [...host.querySelectorAll('[role="tab"]')].find((el) =>
      el.textContent?.includes(getString("sleep_timer_by_songs")),
    ) as HTMLButtonElement;
    expect(songsTab).toBeTruthy();

    act(() => songsTab.click());
    expect(host.textContent).toContain(getString("sleep_timer_songs_one"));
    expect(host.textContent).toContain(getString("sleep_timer_songs_count", 3));

    const threeSongs = [...host.querySelectorAll("button")].find(
      (el) => el.textContent === getString("sleep_timer_songs_count", 3),
    ) as HTMLButtonElement;
    act(() => threeSongs.click());
    expect(useSleepTimerStore.getState().mode).toBe("songs");
    expect(useSleepTimerStore.getState().remainingSongs).toBe(3);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("turns a running timer off, and has no By songs tab in the video menu", () => {
    useSleepTimerStore.getState().startSongs(2, false);
    const onDone = vi.fn();
    act(() => root.render(createElement(SleepTimerPanel, { tone: "music", onDone })));

    expect(host.textContent).toContain(getString("sleep_timer_turn_off"));
    const turnOff = [...host.querySelectorAll("button")].find(
      (el) => el.textContent === getString("sleep_timer_turn_off"),
    ) as HTMLButtonElement;
    act(() => turnOff.click());
    expect(useSleepTimerStore.getState().mode).toBe("off");

    act(() => root.render(createElement(SleepTimerPanel, { tone: "video", onDone })));
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(0);
  });
});
