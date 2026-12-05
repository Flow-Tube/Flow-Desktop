import { describe, expect, it } from "vitest";

import type { LocalMediaFile } from "../api/localMedia";
import type { LocalMatch } from "../api/titleLocalMatches";
import { matchedFiles } from "./useMatchedFiles";

function match(fileId: string, mediaId: string | null, extra: Partial<LocalMatch> = {}): LocalMatch {
  return {
    fileId, mediaId, title: "", year: null, poster: null, confidence: "sure", confirmed: false, modifiedMs: 0, matchedAt: 0,
    fileName: `${fileId}.mkv`, location: "", durationMs: 0, nameTitle: null, nameSeason: null, nameEpisode: null, driveMissing: false, ...extra,
  };
}

function file(id: string): LocalMediaFile {
  return {
    id, path: `/m/${id}.mkv`, folderPath: "/m", kind: "video", title: id, fileName: `${id}.mkv`, artist: "", album: "", durationMs: 0, sizeBytes: 0,
    addedMs: 0, modifiedMs: 0, width: 0, height: 0, frameRate: null, bitrateKbps: null, videoCodec: "", audioCodec: "",
  } as LocalMediaFile;
}

describe("matchedFiles", () => {
  it("keeps a file on a missing drive by name, and prefers a copy that is there", () => {
    const found = matchedFiles(
      [
        match("gone", "title:m603", { driveMissing: true }),
        match("here", "title:m603"),
        match("away", "title:m155", { driveMissing: true }),
        match("guess", "title:m1", { confidence: "likely" }),
        match("hidden", "title:m2"),
      ],
      [file("here"), file("guess")],
    );
    expect(found.get("title:m603")?.file?.id).toBe("here");
    expect(found.get("title:m155")).toEqual({ file: null, fileName: "away.mkv" });
    expect(found.has("title:m1")).toBe(false);
    expect(found.has("title:m2")).toBe(false);
  });
});
