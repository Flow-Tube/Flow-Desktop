import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TitleDownloadProgress, TitleDownloadStatus } from "../lib/api/titleDownloads";

vi.mock("../lib/api/titleDownloads", () => ({
  listSavedTitles: vi.fn(async () => []),
  cancelTitleDownload: vi.fn(),
  deleteSavedTitles: vi.fn(),
  pauseTitleDownload: vi.fn(),
  resumeTitleDownload: vi.fn(),
  startTitleDownload: vi.fn(),
}));

const { useTitleDownloadsStore } = await import("./useTitleDownloadsStore");

function progress(status: TitleDownloadStatus): TitleDownloadProgress {
  return { id: "j1", mediaId: "title:m949", status, title: "Heat", episodeName: null, poster: null, bytes: 0, totalBytes: null, fraction: null, bytesPerSec: null, error: null };
}

describe("useTitleDownloadsStore finished downloads", () => {
  beforeEach(() => useTitleDownloadsStore.setState({ jobs: {}, finished: {} }));

  it("keeps a completed download for the dock until it is dismissed", () => {
    const { update } = useTitleDownloadsStore.getState();
    update(progress("downloading"));
    update(progress("completed"));
    expect(useTitleDownloadsStore.getState().jobs).toEqual({});
    expect(Object.keys(useTitleDownloadsStore.getState().finished)).toEqual(["j1"]);
    useTitleDownloadsStore.getState().dismiss(["j1"]);
    expect(useTitleDownloadsStore.getState().finished).toEqual({});
  });

  it("drops a cancelled download from both", () => {
    const { update } = useTitleDownloadsStore.getState();
    update(progress("downloading"));
    update(progress("cancelled"));
    expect(useTitleDownloadsStore.getState().jobs).toEqual({});
    expect(useTitleDownloadsStore.getState().finished).toEqual({});
  });
});
