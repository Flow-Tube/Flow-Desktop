import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getPickedPosters: vi.fn(), pickPoster: vi.fn() }));
vi.mock("../lib/api/titles", () => api);

import { useTitlePostersStore } from "./useTitlePostersStore";

const matrix = { kind: "movie" as const, tmdb: 603, title: "The Matrix", poster: "https://image.tmdb.org/t/p/w342/own.jpg" };
const choice = { path: "/alt.jpg", url: "https://image.tmdb.org/t/p/w342/alt.jpg", language: null, votes: 5.5 };

describe("useTitlePostersStore", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    useTitlePostersStore.setState({ picked: {}, loaded: false, picking: null });
    api.pickPoster.mockReset();
  });

  it("shows a pick at once and saves its path", async () => {
    api.pickPoster.mockResolvedValue(undefined);
    await useTitlePostersStore.getState().pick(matrix, choice);
    expect(useTitlePostersStore.getState().picked["movie:603"]).toBe(choice.url);
    expect(api.pickPoster).toHaveBeenCalledWith("movie", 603, "/alt.jpg");
    await useTitlePostersStore.getState().pick(matrix, null);
    expect(useTitlePostersStore.getState().picked["movie:603"]).toBeUndefined();
    expect(api.pickPoster).toHaveBeenLastCalledWith("movie", 603, null);
  });

  it("goes back when the save fails", async () => {
    api.pickPoster.mockRejectedValue(new Error("disk full"));
    await useTitlePostersStore.getState().pick(matrix, choice);
    expect(useTitlePostersStore.getState().picked).toEqual({});
  });

  it("keeps a pick made while the saved ones were loading", async () => {
    let finish: (value: Record<string, string>) => void = () => undefined;
    api.getPickedPosters.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    api.pickPoster.mockResolvedValue(undefined);
    const loading = useTitlePostersStore.getState().load();
    await useTitlePostersStore.getState().pick(matrix, choice);
    finish({ "movie:603": "https://image.tmdb.org/t/p/w342/old.jpg", "tv:1396": "https://image.tmdb.org/t/p/w342/bb.jpg" });
    await loading;
    expect(useTitlePostersStore.getState().picked).toEqual({ "movie:603": choice.url, "tv:1396": "https://image.tmdb.org/t/p/w342/bb.jpg" });
  });
});
