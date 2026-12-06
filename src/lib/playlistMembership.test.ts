import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VideoSummary } from "../types/video";

const settings = new Map<string, string>();

vi.mock("./api/db", () => ({
  getSetting: async (key: string) => settings.get(key) ?? null,
  setSetting: async (key: string, value: string) => {
    settings.set(key, value);
  },
}));
vi.mock("./api/youtube", () => ({ getPlaylistDetails: vi.fn() }));

import { WATCH_LATER_PLAYLIST_ID, loadStoredPlaylists } from "./playlistLibrary";
import { playlistsHolding, savablePlaylists, setVideoInPlaylist } from "./playlistMembership";

const OWNED_ID = "playlist-1";
const SAVED_ID = "PLsaved";

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "chan", thumbnailUrl: `thumb-${id}` });

const playlist = (id: string, source: "Owned" | "Saved", trackIds: string[]) => ({
  id,
  name: id,
  tracks: trackIds.map(video),
  createdAt: "2024-01-01T00:00:00.000Z",
  source,
});

const trackIds = async (playlistId: string) =>
  (await loadStoredPlaylists()).find((stored) => stored.id === playlistId)?.tracks.map((track) => track.id);

beforeEach(() => {
  settings.clear();
  settings.set("user_playlists", JSON.stringify([
    playlist(WATCH_LATER_PLAYLIST_ID, "Owned", ["a"]),
    playlist(OWNED_ID, "Owned", ["b"]),
    playlist(SAVED_ID, "Saved", ["a", "b"]),
  ]));
});

describe("playlistsHolding", () => {
  it("names Watch Later and the viewer's playlists that hold the video, never a saved YouTube playlist", async () => {
    const playlists = await loadStoredPlaylists();
    expect(savablePlaylists(playlists).map((stored) => stored.id)).toEqual([WATCH_LATER_PLAYLIST_ID, OWNED_ID]);
    expect([...playlistsHolding(playlists, "a")]).toEqual([WATCH_LATER_PLAYLIST_ID]);
    expect([...playlistsHolding(playlists, "b")]).toEqual([OWNED_ID]);
    expect(playlistsHolding(playlists, "z").size).toBe(0);
  });
});

describe("setVideoInPlaylist", () => {
  it("adds to Watch Later at the top and to a playlist at the end", async () => {
    await setVideoInPlaylist(WATCH_LATER_PLAYLIST_ID, video("n"), true);
    await setVideoInPlaylist(OWNED_ID, video("n"), true);
    expect(await trackIds(WATCH_LATER_PLAYLIST_ID)).toEqual(["n", "a"]);
    expect(await trackIds(OWNED_ID)).toEqual(["b", "n"]);
  });

  it("takes the video out of Watch Later and out of a playlist", async () => {
    await setVideoInPlaylist(WATCH_LATER_PLAYLIST_ID, video("a"), false);
    await setVideoInPlaylist(OWNED_ID, video("b"), false);
    expect(await trackIds(WATCH_LATER_PLAYLIST_ID)).toEqual([]);
    expect(await trackIds(OWNED_ID)).toEqual([]);
  });

  it("rejects when the playlist is gone or isn't the viewer's", async () => {
    await expect(setVideoInPlaylist("missing", video("a"), false)).rejects.toThrow();
    await expect(setVideoInPlaylist(SAVED_ID, video("n"), true)).rejects.toThrow();
  });
});
