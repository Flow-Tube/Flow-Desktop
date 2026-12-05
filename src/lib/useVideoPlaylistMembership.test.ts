import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VideoSummary } from "../types/video";

const settings = new Map<string, string>();
let holdWrite: Promise<void> | null = null;
let failWrite = false;

vi.mock("./api/db", () => ({
  getSetting: async (key: string) => settings.get(key) ?? null,
  setSetting: async (key: string, value: string) => {
    if (holdWrite) await holdWrite;
    if (failWrite) throw new Error("disk full");
    settings.set(key, value);
  },
}));
vi.mock("./api/youtube", () => ({ getPlaylistDetails: vi.fn() }));
const noteVideoSaved = vi.fn();
vi.mock("./videoSaved", () => ({ noteVideoSaved: (video: VideoSummary) => noteVideoSaved(video) }));
const showSaveFailedToast = vi.fn();
vi.mock("./saveToast", () => ({ showSaveFailedToast: (options: unknown) => showSaveFailedToast(options) }));

import { PLAYLIST_LIBRARY_UPDATED_EVENT, WATCH_LATER_PLAYLIST_ID } from "./playlistLibrary";
import { useVideoPlaylistMembership } from "./useVideoPlaylistMembership";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OWNED_ID = "playlist-1";
const video: VideoSummary = { id: "v", title: "Video", channelName: "chan", thumbnailUrl: "thumb-v" };

let state!: ReturnType<typeof useVideoPlaylistMembership>;
function Probe() {
  state = useVideoPlaylistMembership(video);
  return null;
}

const row = (id: string) => state.choices.find((choice) => choice.playlist.id === id)!;
const storedIds = (id: string) =>
  (JSON.parse(settings.get("user_playlists")!) as { id: string; tracks: { id: string }[] }[])
    .find((playlist) => playlist.id === id)!.tracks.map((track) => track.id);
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

describe("useVideoPlaylistMembership", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    holdWrite = null;
    failWrite = false;
    noteVideoSaved.mockClear();
    showSaveFailedToast.mockClear();
    settings.clear();
    settings.set("user_playlists", JSON.stringify([
      { id: WATCH_LATER_PLAYLIST_ID, name: "Watch Later", tracks: [], createdAt: "2024-01-01T00:00:00.000Z", source: "Owned" },
      { id: OWNED_ID, name: "Mine", tracks: [video], createdAt: "2024-01-01T00:00:00.000Z", source: "Owned" },
      { id: "PLsaved", name: "Theirs", tracks: [video], createdAt: "2024-01-01T00:00:00.000Z", source: "Saved" },
    ]));
    host = document.createElement("div");
    root = createRoot(host);
    await act(async () => root.render(createElement(Probe)));
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it("lists Watch Later and the viewer's playlists, marking the ones that hold the video", () => {
    expect(state.loaded).toBe(true);
    expect(state.choices.map((choice) => [choice.playlist.id, choice.saved])).toEqual([
      [WATCH_LATER_PLAYLIST_ID, false],
      [OWNED_ID, true],
    ]);
  });

  it("takes the video out of a playlist that holds it and puts it in one that doesn't", async () => {
    act(() => state.toggle(OWNED_ID));
    await flush();
    expect(row(OWNED_ID).saved).toBe(false);
    expect(storedIds(OWNED_ID)).toEqual([]);
    expect(noteVideoSaved).not.toHaveBeenCalled();

    act(() => state.toggle(WATCH_LATER_PLAYLIST_ID));
    await flush();
    expect(row(WATCH_LATER_PLAYLIST_ID).saved).toBe(true);
    expect(storedIds(WATCH_LATER_PLAYLIST_ID)).toEqual(["v"]);
    expect(noteVideoSaved).toHaveBeenCalledTimes(1);
  });

  it("shows the change at once and keeps it through a library reload until the write lands", async () => {
    let release!: () => void;
    holdWrite = new Promise((resolve) => { release = resolve; });
    act(() => state.toggle(OWNED_ID));
    expect(row(OWNED_ID)).toMatchObject({ saved: false, busy: true });

    await act(async () => { window.dispatchEvent(new Event(PLAYLIST_LIBRARY_UPDATED_EVENT)); });
    await flush();
    expect(row(OWNED_ID).saved).toBe(false);

    act(() => state.toggle(OWNED_ID));
    holdWrite = null;
    await act(async () => release());
    await flush();
    expect(row(OWNED_ID)).toMatchObject({ saved: false, busy: false });
    expect(storedIds(OWNED_ID)).toEqual([]);
  });

  it("puts the row back and offers Retry when the write fails", async () => {
    failWrite = true;
    act(() => state.toggle(OWNED_ID));
    await flush();
    expect(row(OWNED_ID)).toMatchObject({ saved: true, busy: false });
    expect(showSaveFailedToast).toHaveBeenCalledWith(expect.objectContaining({ removed: true }));

    failWrite = false;
    await act(async () => { await (showSaveFailedToast.mock.calls[0]![0] as { retry: () => Promise<void> }).retry(); });
    await flush();
    expect(row(OWNED_ID).saved).toBe(false);
    expect(storedIds(OWNED_ID)).toEqual([]);
  });

  it("makes a playlist and puts the video in it", async () => {
    await act(async () => state.create("New"));
    await flush();
    const made = state.choices.find((choice) => choice.playlist.name === "New");
    expect(made?.saved).toBe(true);
    expect(storedIds(made!.playlist.id)).toEqual(["v"]);
  });
});
