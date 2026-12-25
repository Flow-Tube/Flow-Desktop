import { describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => vi.fn());
vi.mock("./lyrics/http", () => ({ enc: encodeURIComponent, lyricsGetJson: http }));
vi.mock("./api/music", () => ({
  searchMusicTyped: vi.fn((query: string) =>
    Promise.resolve({ sections: [{ items: [{ type: "song", id: query, videoId: query, title: query.split(" ").slice(1).join(" "), artists: [{ name: query.split(" ")[0], id: null }] }] }] }),
  ),
}));

import { blendSimilar, withSimilarSongs } from "./similarSongs";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import type { SongItem } from "../types/music";

const song = (id: string, artist = "A"): SongItem =>
  ({ id, videoId: id, title: id, artists: [{ name: artist, id: null }], album: null, duration: 200, thumbnail: "", musicVideoType: null, explicit: false, playlistId: null, params: null });
const ids = (songs: SongItem[]) => songs.map((entry) => entry.id);
const turn = (on: boolean) =>
  useAppSettingsStore.setState((state) => ({ values: { ...state.values, [SETTINGS.MUSIC_RADIO_SIMILAR]: String(on) } }));

describe("similar songs in endless radio", () => {
  it("come after every third song, the radio's own order kept", () => {
    expect(ids(blendSimilar(["1", "2", "3", "4", "5", "6", "7"].map((id) => song(id)), [song("x"), song("2"), song("y"), song("z")]))).toEqual(
      ["1", "2", "3", "x", "4", "5", "6", "y", "7", "z"],
    );
  });

  it("are never asked for while the setting is off", async () => {
    turn(false);
    const ranked = [song("1")];
    expect(await withSimilarSongs(ranked, song("seed"), () => true)).toBe(ranked);
    expect(http).not.toHaveBeenCalled();
  });

  it("are found through ListenBrainz, and the radio plays on without its answer", async () => {
    turn(true);
    http.mockResolvedValueOnce([{ recording_mbid: "m", recording_name: "seed", artist_credit_name: "A" }]);
    http.mockResolvedValueOnce([{ recording_mbid: "n", recording_name: "Clocks", artist_credit_name: "Coldplay" }]);
    expect(ids(await withSimilarSongs([song("1")], song("seed"), () => true))).toEqual(["1", "Coldplay Clocks"]);
    http.mockRejectedValueOnce(new Error("503"));
    expect(ids(await withSimilarSongs([song("1")], song("seed"), () => true))).toEqual(["1"]);
  });
});
