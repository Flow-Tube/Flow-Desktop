import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Episode, Season } from "../api/titles";

const api = vi.hoisted(() => ({ getSeason: vi.fn(), getShow: vi.fn(), getEpisodeFlags: vi.fn() }));
vi.mock("../api/titles", () => api);

import { nextEpisodeOf } from "./nextEpisode";

const episode = (season: number, number: number): Episode => ({
  id: `title:e7:${season}:${number}`,
  number,
  name: "",
  overview: "",
  still: null,
  airDate: "2020-01-01",
  runtimeMin: 24,
});
const season = (number: number, count: number): Season => ({
  show: 7,
  number,
  name: "",
  overview: "",
  poster: null,
  episodes: Array.from({ length: count }, (_, i) => episode(number, i + 1)),
});

describe("nextEpisodeOf", () => {
  beforeEach(() => {
    api.getSeason.mockImplementation(async (_show: number, number: number) => season(number, 3));
    api.getShow.mockResolvedValue({ seasons: [1, 2].map((number) => ({ number, episodeCount: 3 })) });
    api.getEpisodeFlags.mockImplementation(async (_show: number, number: number) =>
      number === 1 ? { "title:e7:1:2": "filler", "title:e7:1:3": "filler" } : { "title:e7:2:1": "recap" },
    );
  });

  it("plays filler while it isn't hidden", async () => {
    expect((await nextEpisodeOf(7, 1, 1))?.mediaId).toBe("title:e7:1:2");
    expect(api.getEpisodeFlags).not.toHaveBeenCalled();
  });

  it("passes over filler into the next season, keeping recaps", async () => {
    expect((await nextEpisodeOf(7, 1, 1, true))?.mediaId).toBe("title:e7:2:1");
  });

  it("plays on when the flags can't be read", async () => {
    api.getEpisodeFlags.mockRejectedValue(new Error("offline"));
    expect((await nextEpisodeOf(7, 1, 1, true))?.mediaId).toBe("title:e7:1:2");
  });
});
