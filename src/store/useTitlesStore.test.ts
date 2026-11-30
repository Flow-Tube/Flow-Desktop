import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getTitleLibrary: vi.fn(),
  getTitleProgress: vi.fn(),
  setTitleSaved: vi.fn(),
  setTitlesWatched: vi.fn(),
}));
vi.mock("../lib/api/titles", () => api);

import { titleKey, useTitlesStore, watchedIds } from "./useTitlesStore";
import type { TitleSummary } from "../lib/api/titles";

const matrix: TitleSummary = {
  id: "title:m603",
  kind: "movie",
  tmdb: 603,
  title: "The Matrix",
  originalTitle: "The Matrix",
  year: 1999,
  overview: "",
  poster: null,
  backdrop: null,
  rating: null,
};

describe("useTitlesStore", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useTitlesStore.setState({ library: [], libraryLoaded: true, progress: {} });
  });

  it("saves to the watchlist at once and goes back when the save fails", async () => {
    api.setTitleSaved.mockResolvedValueOnce(undefined);
    await useTitlesStore.getState().toggleSaved(matrix);
    expect(useTitlesStore.getState().library.map((e) => e.id)).toEqual(["title:m603"]);
    expect(api.setTitleSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "title:m603", kind: "movie" }), true);

    api.setTitleSaved.mockRejectedValueOnce(new Error("disk"));
    await useTitlesStore.getState().toggleSaved(matrix);
    expect(useTitlesStore.getState().library.map((e) => e.id)).toEqual(["title:m603"]);
  });

  it("marks episodes watched and rolls back on failure", async () => {
    api.setTitlesWatched.mockResolvedValueOnce(undefined);
    await useTitlesStore.getState().setWatched("tv", 1399, ["title:e1399:1:1", "title:e1399:1:2"], true);
    expect([...watchedIds(useTitlesStore.getState().progress[titleKey("tv", 1399)])]).toEqual(["title:e1399:1:1", "title:e1399:1:2"]);

    api.setTitlesWatched.mockRejectedValueOnce(new Error("disk"));
    await useTitlesStore.getState().setWatched("tv", 1399, ["title:e1399:1:1"], false);
    expect(watchedIds(useTitlesStore.getState().progress[titleKey("tv", 1399)]).has("title:e1399:1:1")).toBe(true);
  });
});
