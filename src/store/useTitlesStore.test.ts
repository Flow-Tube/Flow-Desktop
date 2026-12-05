import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getTitleLibrary: vi.fn(),
  getTitleProgress: vi.fn(),
  setTitleSaved: vi.fn(),
  setTitlesWatched: vi.fn(),
}));
vi.mock("../lib/api/titles", () => api);
const tracker = vi.hoisted(() => ({ trackTitle: vi.fn(), rateTitleProgress: vi.fn(), markShowWatched: vi.fn(), undoBulkMark: vi.fn() }));
vi.mock("../lib/api/titleTracker", () => tracker);

import { titleKey, useTitlesStore, watchedIds } from "./useTitlesStore";
import { useUiStore } from "./useUiStore";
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

  it("tracks a title at once, keeps what the backend stored, and goes back on failure", async () => {
    tracker.trackTitle.mockImplementationOnce(async (entry, change) => ({ ...entry, status: change.status, startedAt: 42 }));
    await useTitlesStore.getState().track(matrix, { type: "status", status: "watching" });
    expect(useTitlesStore.getState().library).toEqual([expect.objectContaining({ id: "title:m603", status: "watching", startedAt: 42 })]);

    tracker.trackTitle.mockRejectedValueOnce(new Error("disk"));
    await useTitlesStore.getState().track(matrix, { type: "rating", rating: 9 });
    expect(useTitlesStore.getState().library[0]).toMatchObject({ status: "watching", rating: null });
  });

  it("rates an episode at once and goes back on failure", async () => {
    tracker.rateTitleProgress.mockResolvedValueOnce(undefined);
    await useTitlesStore.getState().rateProgress("tv", 1399, "title:e1399:1:1", 7);
    expect(useTitlesStore.getState().progress[titleKey("tv", 1399)]).toEqual([expect.objectContaining({ mediaId: "title:e1399:1:1", rating: 7, watched: false })]);

    tracker.rateTitleProgress.mockRejectedValueOnce(new Error("disk"));
    await useTitlesStore.getState().rateProgress("tv", 1399, "title:e1399:1:1", 3);
    expect(useTitlesStore.getState().progress[titleKey("tv", 1399)]?.[0]?.rating).toBe(7);
  });

  it("marks a show at once and offers an Undo that takes it back", async () => {
    const mark = { ids: ["title:e1396:1:1", "title:e1396:1:2"], diaryId: 4, previous: null, show: 1396 };
    tracker.markShowWatched.mockResolvedValueOnce(mark);
    tracker.undoBulkMark.mockResolvedValueOnce(undefined);
    api.getTitleProgress.mockResolvedValue([]);
    api.getTitleLibrary.mockResolvedValue([]);
    await useTitlesStore.getState().markShow(1396, { season: 1, episode: 2 });
    expect(tracker.markShowWatched).toHaveBeenCalledWith(1396, { season: 1, episode: 2 });
    const toast = useUiStore.getState().toast;
    expect(toast?.message).toBe("Marked 2 episodes watched");
    toast?.actions[0]?.onSelect?.();
    await vi.waitFor(() => expect(tracker.undoBulkMark).toHaveBeenCalledWith(mark));
  });
});
