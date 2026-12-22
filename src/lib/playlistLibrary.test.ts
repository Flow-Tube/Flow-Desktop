import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VideoSummary } from "../types/video";

const settings = new Map<string, string>();
const setSetting = vi.fn(async (key: string, value: string) => {
  settings.set(key, value);
});

vi.mock("./api/db", () => ({
  getSetting: async (key: string) => settings.get(key) ?? null,
  setSetting: (key: string, value: string) => setSetting(key, value),
}));
const getPlaylistDetails = vi.fn();
vi.mock("./api/youtube", () => ({
  getPlaylistDetails: (id: string) => getPlaylistDetails(id),
}));

import {
  WATCH_LATER_PLAYLIST_ID,
  addVideoToStoredPlaylist,
  addVideoToWatchLater,
  addVideosToStoredPlaylist,
  getStoredPlaylistById,
  moveStoredPlaylistTrack,
  removeVideoFromStoredPlaylist,
  removeVideosFromStoredPlaylist,
  restoreStoredPlaylistTrack,
  restoreStoredPlaylistTracks,
  savePlaylistToLibrary,
  updateStoredPlaylistDetails,
  updateStoredPlaylistTracks,
} from "./playlistLibrary";

const NOW = Date.UTC(2026, 9, 1, 12);
const OWNED_ID = "playlist-1";
const SAVED_ID = "PLsaved";

const video = (id: string, extra: Partial<VideoSummary> = {}): VideoSummary => ({
  id,
  title: id,
  channelName: "chan",
  thumbnailUrl: `thumb-${id}`,
  ...extra,
});

const seed = (playlists: unknown[]) => {
  settings.clear();
  setSetting.mockClear();
  getPlaylistDetails.mockReset();
  settings.set("user_playlists", JSON.stringify(playlists));
};

const seedLibrary = () =>
  seed([
    {
      id: WATCH_LATER_PLAYLIST_ID,
      name: "Watch Later",
      tracks: [video("a"), video("b"), video("c")],
      createdAt: "2024-01-01T00:00:00.000Z",
      source: "Owned",
    },
    {
      id: SAVED_ID,
      name: "Saved",
      tracks: [video("a")],
      createdAt: "2024-01-01T00:00:00.000Z",
      source: "Saved",
      thumbnailUrl: "card-thumb",
      videoCountText: "500 videos",
    },
  ]);

const storedIds = async () =>
  (await getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID))?.tracks.map((track) => track.id);

describe("updateStoredPlaylistTracks", () => {
  beforeEach(seedLibrary);

  it("skips the write when an updater returns the stored tracks unchanged", async () => {
    await updateStoredPlaylistTracks(WATCH_LATER_PLAYLIST_ID, (tracks) => tracks);
    expect(setSetting).not.toHaveBeenCalled();
  });

  it("derives the thumbnail and count from the new tracks", async () => {
    const updated = await updateStoredPlaylistTracks(WATCH_LATER_PLAYLIST_ID, [video("c")]);
    expect(updated?.thumbnailUrl).toBe("thumb-c");
    expect(updated?.videoCountText).toBe("1 video");
  });

  it("keeps a saved playlist's full count text when its first-page snapshot changes", async () => {
    const updated = await updateStoredPlaylistTracks(SAVED_ID, [video("x"), video("y")]);
    expect(updated?.tracks.map((track) => track.id)).toEqual(["x", "y"]);
    expect(updated?.thumbnailUrl).toBe("thumb-x");
    expect(updated?.videoCountText).toBe("500 videos");
  });

  it("runs changes made at the same time one after another, so neither undoes the other", async () => {
    await Promise.all([
      addVideoToWatchLater(video("new")),
      updateStoredPlaylistTracks(WATCH_LATER_PLAYLIST_ID, (tracks) =>
        tracks.map((track) => (track.id === "a" ? { ...track, durationSeconds: 99 } : track))),
    ]);
    const stored = await getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID);
    expect(stored?.tracks.map((track) => track.id)).toEqual(["new", "a", "b", "c"]);
    expect(stored?.tracks.find((track) => track.id === "a")?.durationSeconds).toBe(99);
  });
});

describe("moveStoredPlaylistTrack", () => {
  beforeEach(seedLibrary);

  it("moves a track after another, or to the front", async () => {
    await moveStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, "a", "c");
    expect(await storedIds()).toEqual(["b", "c", "a"]);

    await moveStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, "c", null);
    expect(await storedIds()).toEqual(["c", "b", "a"]);
  });

  it("is a no-op when the anchor is no longer in the playlist", async () => {
    await moveStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, "a", "gone");
    expect(await storedIds()).toEqual(["a", "b", "c"]);
    expect(setSetting).not.toHaveBeenCalled();
  });
});

describe("removeVideoFromStoredPlaylist", () => {
  beforeEach(seedLibrary);

  it("removes by id and refreshes the thumbnail", async () => {
    const updated = await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, "a");
    expect(updated?.tracks.map((track) => track.id)).toEqual(["b", "c"]);
    expect(updated?.thumbnailUrl).toBe("thumb-b");
  });

  it("does not write when the video is not in the playlist", async () => {
    await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, "gone");
    expect(setSetting).not.toHaveBeenCalled();
  });

  it("clears the thumbnail and count when the last Watch Later track is removed", async () => {
    seed([{
      id: WATCH_LATER_PLAYLIST_ID,
      name: "Watch Later",
      tracks: [video("only")],
      createdAt: "2024-01-01T00:00:00.000Z",
      source: "Owned",
    }]);

    const updated = await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, "only");

    expect(updated?.tracks).toEqual([]);
    expect(updated?.thumbnailUrl).toBeNull();
    expect(updated?.videoCount).toBeNull();
    expect(updated?.videoCountText).toBeNull();
    const stored = await getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID);
    expect(stored?.thumbnailUrl).toBeNull();
  });
});

describe("addVideoToWatchLater", () => {
  beforeEach(seedLibrary);

  it("uses the new first track's thumbnail", async () => {
    await addVideoToWatchLater(video("new"));

    const stored = await getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID);
    expect(stored?.tracks.map((track) => track.id)).toEqual(["new", "a", "b", "c"]);
    expect(stored?.thumbnailUrl).toBe("thumb-new");
  });
});

describe("restoreStoredPlaylistTrack", () => {
  beforeEach(seedLibrary);

  it("puts a track back after the one it followed, or first", async () => {
    await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, "b");
    await restoreStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, video("b"), "a");
    expect(await storedIds()).toEqual(["a", "b", "c"]);

    await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, "a");
    await restoreStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, video("a"), null);
    expect(await storedIds()).toEqual(["a", "b", "c"]);
  });

  it("puts it last when the track it followed is gone, and never twice", async () => {
    await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, "b");
    await restoreStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, video("b"), "gone");
    expect(await storedIds()).toEqual(["a", "c", "b"]);

    await restoreStoredPlaylistTrack(WATCH_LATER_PLAYLIST_ID, video("b"), "a");
    expect(await storedIds()).toEqual(["a", "c", "b"]);
  });
});

describe("add times", () => {
  const addedAt = async (playlistId: string) =>
    Object.fromEntries(
      (await getStoredPlaylistById(playlistId))?.tracks.map((track) => [track.id, track.addedAtInPlaylist ?? null]) ?? [],
    );

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    seed([
      { id: WATCH_LATER_PLAYLIST_ID, name: "Watch Later", tracks: [video("old")], source: "Owned" },
      { id: OWNED_ID, name: "Mine", tracks: [video("old")], source: "Owned" },
      { id: SAVED_ID, name: "Saved", tracks: [video("kept", { addedAtInPlaylist: 1_000 })], source: "Saved" },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stamps a video added to Watch Later", async () => {
    await addVideoToWatchLater(video("new"));
    expect(await addedAt(WATCH_LATER_PLAYLIST_ID)).toEqual({ new: NOW, old: null });
  });

  it("stamps a video added to an owned playlist", async () => {
    await addVideoToStoredPlaylist(OWNED_ID, video("new"));
    expect(await addedAt(OWNED_ID)).toEqual({ old: null, new: NOW });
  });

  it("does not restamp a video already in the playlist", async () => {
    await addVideoToStoredPlaylist(OWNED_ID, video("new"));
    vi.setSystemTime(NOW + 60_000);
    await addVideoToStoredPlaylist(OWNED_ID, video("new"));
    expect((await addedAt(OWNED_ID)).new).toBe(NOW);
  });

  it("stamps a saved playlist's new tracks and keeps the times it already had", async () => {
    getPlaylistDetails.mockResolvedValue({ title: "Saved", videos: [video("kept"), video("fresh")] });
    await savePlaylistToLibrary({ type: "playlist", id: SAVED_ID, title: "Saved" });
    expect(await addedAt(SAVED_ID)).toEqual({ kept: 1_000, fresh: NOW });
  });
});

describe("addVideosToStoredPlaylist", () => {
  beforeEach(() => {
    seed([
      { id: OWNED_ID, name: "Mine", tracks: [video("old")], createdAt: "2024-01-01T00:00:00.000Z", source: "Owned" },
      { id: SAVED_ID, name: "Saved", tracks: [], createdAt: "2024-01-01T00:00:00.000Z", source: "Saved" },
      { id: WATCH_LATER_PLAYLIST_ID, name: "Watch Later", tracks: [video("wl")], createdAt: "2024-01-01T00:00:00.000Z", source: "Owned" },
    ]);
  });

  const trackIds = async (id: string) => (await getStoredPlaylistById(id))?.tracks.map((track) => track.id);

  it("adds what the playlist lacks, once each, in order", async () => {
    const result = await addVideosToStoredPlaylist(OWNED_ID, [video("old"), video("x"), video("y"), video("x")]);
    expect(result?.added).toBe(2);
    expect(await trackIds(OWNED_ID)).toEqual(["old", "x", "y"]);
    expect((await getStoredPlaylistById(OWNED_ID))?.videoCount).toBe(3);
  });

  it("keeps Watch Later newest first", async () => {
    await addVideosToStoredPlaylist(WATCH_LATER_PLAYLIST_ID, [video("x"), video("y")]);
    expect(await trackIds(WATCH_LATER_PLAYLIST_ID)).toEqual(["y", "x", "wl"]);
  });

  it("reports nothing added without writing when all are there", async () => {
    setSetting.mockClear();
    expect((await addVideosToStoredPlaylist(OWNED_ID, [video("old")]))?.added).toBe(0);
    expect(setSetting).not.toHaveBeenCalled();
  });

  it("refuses a saved playlist", async () => {
    expect(await addVideosToStoredPlaylist(SAVED_ID, [video("x")])).toBeNull();
  });
});

describe("updateStoredPlaylistDetails", () => {
  beforeEach(() => {
    seed([
      { id: OWNED_ID, name: "Mine", tracks: [], createdAt: "2024-01-01T00:00:00.000Z", source: "Owned" },
      { id: "titled", name: "Old", sourceTitle: "Old", tracks: [], createdAt: "2024-01-01T00:00:00.000Z", source: "Owned" },
      { id: SAVED_ID, name: "Saved", tracks: [], createdAt: "2024-01-01T00:00:00.000Z", source: "Saved" },
    ]);
  });

  it("renames and describes an owned playlist", async () => {
    await updateStoredPlaylistDetails(OWNED_ID, "  New name ", " Notes ");
    const stored = await getStoredPlaylistById(OWNED_ID);
    expect(stored?.name).toBe("New name");
    expect(stored?.description).toBe("Notes");
  });

  it("wins over a captured source title", async () => {
    await updateStoredPlaylistDetails("titled", "New", "");
    expect((await getStoredPlaylistById("titled"))?.name).toBe("New");
  });

  it("leaves saved and built-in playlists alone", async () => {
    expect(await updateStoredPlaylistDetails(SAVED_ID, "New", "")).toBeNull();
    expect(await updateStoredPlaylistDetails(WATCH_LATER_PLAYLIST_ID, "New", "")).toBeNull();
  });
});

describe("removing several tracks", () => {
  const trackIds = async () => (await getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID))?.tracks.map((track) => track.id);

  beforeEach(() => {
    seed([{ id: WATCH_LATER_PLAYLIST_ID, name: "Watch Later", tracks: [video("a"), video("b"), video("c"), video("d")], source: "Owned" }]);
  });

  it("removes them in one write", async () => {
    setSetting.mockClear();
    const removed = await removeVideosFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, new Set(["b", "c"]));
    expect(removed.map((entry) => entry.track.id)).toEqual(["b", "c"]);
    expect(await trackIds()).toEqual(["a", "d"]);
    expect(setSetting).toHaveBeenCalledTimes(1);
  });

  it("puts them back where they were, even neighbours and the first", async () => {
    const removed = await removeVideosFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, new Set(["a", "b", "c"]));
    await restoreStoredPlaylistTracks(WATCH_LATER_PLAYLIST_ID, removed);
    expect(await trackIds()).toEqual(["a", "b", "c", "d"]);
  });
});
