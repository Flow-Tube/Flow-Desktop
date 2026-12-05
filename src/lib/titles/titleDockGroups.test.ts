import { describe, expect, it } from "vitest";

import type { TitleDownloadProgress, TitleDownloadStatus } from "../api/titleDownloads";
import { titleDockGroups, titleGroupFraction, titleGroupState } from "./titleDockGroups";

function job(mediaId: string, status: TitleDownloadStatus = "downloading", fraction: number | null = 0.5): TitleDownloadProgress {
  return {
    id: `job-${mediaId}`,
    mediaId,
    status,
    title: mediaId.startsWith("title:e1396") ? "Breaking Bad" : "Heat",
    episodeName: null,
    poster: mediaId.startsWith("title:e1396") ? "bb.jpg" : null,
    bytes: 0,
    totalBytes: null,
    fraction,
    bytesPerSec: null,
    error: null,
  };
}

describe("titleDockGroups", () => {
  it("gives one download its own card", () => {
    expect(titleDockGroups([job("title:m949")])).toEqual([{ kind: "single", job: job("title:m949") }]);
  });

  it("puts a season under its show, still going first, then by episode", () => {
    const groups = titleDockGroups([
      job("title:e1396:1:3", "queued"),
      job("title:e1396:1:1", "completed"),
      job("title:e1396:1:2"),
    ]);
    expect(groups).toHaveLength(1);
    const show = groups[0]!;
    expect(show.kind).toBe("show");
    if (show.kind !== "show") return;
    expect(show.showId).toBe("title:t1396");
    expect(show.season).toBe(1);
    expect(show.poster).toBe("bb.jpg");
    expect(show.jobs.map((j) => j.mediaId)).toEqual(["title:e1396:1:2", "title:e1396:1:3", "title:e1396:1:1"]);
  });

  it("leaves the season out when a show's episodes span two", () => {
    const [show] = titleDockGroups([job("title:e1396:1:7"), job("title:e1396:2:1")]);
    expect(show?.kind === "show" && show.season).toBeNull();
  });

  it("batches unrelated downloads, and a lone episode joins the batch", () => {
    const groups = titleDockGroups([job("title:m949"), job("title:e95396:2:3"), job("title:m129")]);
    expect(groups.map((g) => g.kind)).toEqual(["batch"]);
  });

  it("keeps a show card apart from the batch", () => {
    const groups = titleDockGroups([job("title:m949"), job("title:e1396:1:1"), job("title:e1396:1:2"), job("title:m129")]);
    expect(groups.map((g) => g.kind)).toEqual(["show", "batch"]);
  });

  it("keeps a show card apart from a single", () => {
    const groups = titleDockGroups([job("title:e1396:1:1"), job("title:m949"), job("title:e1396:1:2")]);
    expect(groups.map((g) => g.kind)).toEqual(["show", "single"]);
  });
});

describe("titleGroupState", () => {
  it("reads like the YouTube batch card", () => {
    expect(titleGroupState([job("a"), job("b", "completed")])).toBe("running");
    expect(titleGroupState([job("a", "paused"), job("b", "completed")])).toBe("paused");
    expect(titleGroupState([job("a", "completed"), job("b", "completed")])).toBe("done");
    expect(titleGroupState([job("a", "failed"), job("b", "completed")])).toBe("failed");
  });
});

describe("titleGroupFraction", () => {
  it("counts finished and failed downloads as whole", () => {
    expect(titleGroupFraction([job("a", "downloading", 0.5), job("b", "completed"), job("c", "failed")])).toBeCloseTo(2.5 / 3);
    expect(titleGroupFraction([])).toBeNull();
  });
});
