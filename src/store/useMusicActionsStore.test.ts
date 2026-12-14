import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  blockMusicArtist: vi.fn(),
  dislikeMusicArtist: vi.fn(),
  unblockMusicArtist: vi.fn(),
}));
vi.mock("../lib/api/music", () => api);
vi.mock("../lib/api/db", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => undefined),
}));
vi.mock("../lib/recap/recapQueue", () => ({ recapArtistSaidNo: vi.fn() }));

import type { SongItem } from "../types/music";
import { useMusicActionsStore } from "./useMusicActionsStore";

const song: SongItem = {
  id: "song-1",
  title: "A song",
  artists: [{ name: "Artist", id: "UCartist" }],
  album: null,
  duration: 180,
  musicVideoType: null,
  thumbnail: "",
  explicit: false,
  videoId: "song-1",
  playlistId: null,
  params: null,
};

describe("music feedback", () => {
  beforeEach(() => {
    useMusicActionsStore.setState({
      dismissedTrackIds: new Set(),
      blockedArtists: new Map(),
      suppressedArtistKeys: new Map(),
    });
    for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(undefined);
  });

  it("hides the track and sets its artist aside", async () => {
    await useMusicActionsStore.getState().notInterested(song);
    const state = useMusicActionsStore.getState();
    expect(state.dismissedTrackIds.has("song-1")).toBe(true);
    expect(state.suppressedArtistKeys.has("UCartist")).toBe(true);
  });

  it("puts the track back and reports it when the backend fails", async () => {
    api.dislikeMusicArtist.mockRejectedValue(new Error("brain"));
    await expect(useMusicActionsStore.getState().notInterested(song)).rejects.toThrow("brain");
    const state = useMusicActionsStore.getState();
    expect(state.dismissedTrackIds.size).toBe(0);
    expect(state.suppressedArtistKeys.size).toBe(0);
  });

  it("undoes a block that the backend refused, on its own or from a second Not interested", async () => {
    api.blockMusicArtist.mockRejectedValue(new Error("db"));
    await expect(useMusicActionsStore.getState().blockArtist({ id: "UCartist", name: "Artist" })).rejects.toThrow("db");
    expect(useMusicActionsStore.getState().blockedArtists.size).toBe(0);

    useMusicActionsStore.setState({ suppressedArtistKeys: new Map([["UCartist", Date.now()]]) });
    await expect(useMusicActionsStore.getState().notInterested(song)).rejects.toThrow("db");
    const state = useMusicActionsStore.getState();
    expect(state.dismissedTrackIds.size).toBe(0);
    expect(state.blockedArtists.size).toBe(0);
    expect(state.suppressedArtistKeys.has("UCartist")).toBe(true);
  });
});
