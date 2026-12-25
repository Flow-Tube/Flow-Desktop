import { beforeEach, describe, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("./api/db", () => ({
  getSetting: vi.fn(() => Promise.resolve(stored.value)),
  setSetting: vi.fn((_key: string, value: string) => {
    stored.value = value;
    return Promise.resolve();
  }),
}));

import { deletePlaylists, mergePlaylists, setPlaylistCover } from "./iosPlaylistExtras";
import { loadStoredPlaylists, type StoredPlaylist } from "./playlistLibrary";

const video = (id: string) => ({ id, title: id, channelName: "C", thumbnailUrl: `https://img.example/${id}.jpg` });
const playlist = (id: string, ...videos: string[]): StoredPlaylist => ({ id, name: id, source: "Owned", tracks: videos.map(video) });
const names = async () => (await loadStoredPlaylists()).map((entry) => entry.name);

describe("playlists merged into one", () => {
  beforeEach(() => {
    stored.value = JSON.stringify([playlist("one", "a", "b"), playlist("two", "b", "c")]);
  });

  it("holds every video once and leaves the originals alone", async () => {
    const [, one, two] = await loadStoredPlaylists();
    const merged = await mergePlaylists([two!, one!], "Both");
    expect(merged.tracks.map((track) => track.id)).toEqual(["b", "c", "a"]);
    expect(await names()).toEqual(["Watch Later", "one", "two", "Both"]);
  });

  it("deletes the originals and brings them back", async () => {
    const undo = await deletePlaylists(new Set(["one", "watch-later"]));
    expect(await names()).toEqual(["Watch Later", "two"]);
    await undo();
    expect(await names()).toEqual(["Watch Later", "two", "one"]);
  });

  it("goes back to the first video's picture once a picked cover is reset", async () => {
    expect(await setPlaylistCover("one", "data:image/jpeg;base64,x")).toMatchObject({ customCover: true, thumbnailUrl: "data:image/jpeg;base64,x" });
    expect(await setPlaylistCover("one", null)).toMatchObject({ customCover: false, thumbnailUrl: "https://img.example/a.jpg" });
  });
});
