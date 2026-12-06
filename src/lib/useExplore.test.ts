import { describe, expect, it } from "vitest";
import { BackendApiError } from "./api/errors";
import { exploreErrorKey, seeAllPlaylistId, shelvesWithShorts } from "./useExplore";
import type { ExploreShelf } from "../types/video";

describe("exploreErrorKey", () => {
  it("names YouTube's limit apart from any other failure", () => {
    expect(exploreErrorKey(new BackendApiError("limited", "rateLimited", null))).toBe("explore_rate_limited");
    expect(exploreErrorKey({ message: "limited", kind: "rateLimited" })).toBe("explore_rate_limited");
    expect(exploreErrorKey(new BackendApiError("down", "network", null))).toBe("explore_load_error");
  });
});

describe("shelvesWithShorts", () => {
  const video = (id: string, isShort: boolean) => ({ id, title: id, channelName: "", isShort });
  const shelf = (title: string, videos: ExploreShelf["videos"]): ExploreShelf => ({ title, videos });

  it("takes Shorts out and drops a shelf left empty", () => {
    const shelves = [shelf("Mixed", [video("a", true), video("b", false)]), shelf("Reels", [video("c", true)])];
    expect(shelvesWithShorts(shelves, false)).toEqual([{ ...shelf("Mixed", [video("b", false)]), shorts: [] }]);
    expect(shelvesWithShorts(shelves, true)).toBe(shelves);
  });

  it("keeps a shelf of playlists or games, which has no videos", () => {
    const mixes: ExploreShelf = { title: "Mixes", videos: [], playlists: [{ type: "playlist", id: "RDCLAK5uy_a", title: "A" }] };
    const games: ExploreShelf = { title: "Games", videos: [], games: [{ title: "G", channelId: "UCg" }] };
    expect(shelvesWithShorts([mixes, games], false)).toEqual([{ ...mixes, shorts: [] }, { ...games, shorts: [] }]);
  });

  it("drops a row of Shorts when Shorts are hidden", () => {
    const reels: ExploreShelf = { title: "Featured Shorts", videos: [], shorts: [{ id: "s", title: "S" }] };
    expect(shelvesWithShorts([reels], false)).toEqual([]);
    expect(shelvesWithShorts([reels], true)).toEqual([reels]);
  });
});

describe("seeAllPlaylistId", () => {
  it("opens a playlist target as that playlist and leaves a grid target alone", () => {
    const shelf = (browseId: string): ExploreShelf => ({ title: "", videos: [], more: { browseId, params: null } });
    expect(seeAllPlaylistId(shelf("VLOLAK5uy_new"))).toBe("OLAK5uy_new");
    expect(seeAllPlaylistId(shelf("UC4R8DWoMoI7CAwX8_LjQHig"))).toBeNull();
    expect(seeAllPlaylistId({ title: "", videos: [] })).toBeNull();
  });
});
