import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getLocalMatches: vi.fn(),
  runLocalMatching: vi.fn(() => Promise.resolve(0)),
  setLocalMatch: vi.fn(() => Promise.resolve()),
}));
vi.mock("../lib/api/titleLocalMatches", () => api);

const settings = vi.hoisted(() => ({ titlesOn: "true" }));
vi.mock("./useAppSettingsStore", () => ({ getSettingValue: () => settings.titlesOn }));

import type { LocalMatch } from "../lib/api/titleLocalMatches";
import { needsReview, useLocalMatchesStore } from "./useLocalMatchesStore";

const guess: LocalMatch = {
  fileId: "local_0123456789abcdef",
  mediaId: "title:m329865",
  title: "Arrival",
  year: 2016,
  poster: null,
  confidence: "likely",
  confirmed: false,
  modifiedMs: 1,
  matchedAt: 1,
  fileName: "arrival.mkv",
  location: "Movies",
  durationMs: 0,
  nameTitle: "arrival",
  nameSeason: null,
  nameEpisode: null,
  driveMissing: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  settings.titlesOn = "true";
  api.getLocalMatches.mockResolvedValue([guess]);
  useLocalMatchesStore.setState({ matches: [], loaded: false, running: false });
});

describe("useLocalMatchesStore", () => {
  it("runs the matcher, then reads the matches", async () => {
    await useLocalMatchesStore.getState().run();
    expect(api.runLocalMatching).toHaveBeenCalledOnce();
    expect(useLocalMatchesStore.getState().matches).toEqual([guess]);
    expect(needsReview(guess)).toBe(true);
  });

  it("does nothing while Movies & TV is off", async () => {
    settings.titlesOn = "false";
    await useLocalMatchesStore.getState().run();
    expect(api.runLocalMatching).not.toHaveBeenCalled();
    expect(api.getLocalMatches).not.toHaveBeenCalled();
  });

  it("shows a choice at once and takes it back when saving fails", async () => {
    useLocalMatchesStore.setState({ matches: [guess] });
    const saved = useLocalMatchesStore.getState().choose(guess.fileId, null);
    const shown = useLocalMatchesStore.getState().matches[0]!;
    expect(shown.confirmed && shown.mediaId === null && !needsReview(shown)).toBe(true);
    await saved;

    api.setLocalMatch.mockRejectedValueOnce(new Error("disk full"));
    useLocalMatchesStore.setState({ matches: [guess] });
    await expect(useLocalMatchesStore.getState().choose(guess.fileId, null)).rejects.toThrow("disk full");
    expect(useLocalMatchesStore.getState().matches).toEqual([guess]);
  });
});
