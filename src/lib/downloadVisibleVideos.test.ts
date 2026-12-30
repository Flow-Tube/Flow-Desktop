import { describe, expect, it } from "vitest";
import { visibleDownloadedVideos } from "./downloadVisibleVideos";
import type { DownloadRecord } from "./api/downloads";

const videoRecord = (id: number, videoId: string, collectionDbId: number | null = null): DownloadRecord =>
  ({
    id,
    videoId,
    title: `Video ${videoId}`,
    author: "Channel",
    mediaKind: "video",
    collectionDbId,
    filePath: `/downloads/${videoId}.mp4`,
    thumbnailUrl: null,
    coverUrl: null,
    durationSeconds: 120,
    qualityLabel: "1080p",
    fileSizeBytes: 1024,
    loudnessDb: null,
    createdAt: "2026-12-30T00:00:00Z",
    artistsJson: null,
    album: null,
    albumId: null,
    albumArtist: null,
    trackNumber: null,
    trackTotal: null,
    releaseDate: null,
    description: null,
    channelId: null,
    container: "mp4",
    videoCodec: "h264",
    chaptersJson: null,
    sponsorblockJson: null,
    subtitlesJson: null,
  }) as DownloadRecord;

describe("visibleDownloadedVideos", () => {
  it("shows only standalone videos when collection videos are grouped under Playlists", () => {
    const list = [videoRecord(1, "v1", null), videoRecord(2, "v2", 10), videoRecord(3, "v3", 10)];
    expect(visibleDownloadedVideos(list, false).map((r) => r.videoId)).toEqual(["v1"]);
  });

  it("includes downloaded playlist videos and deduplicates by videoId when viewing Videos or searching", () => {
    const list = [
      videoRecord(1, "v1", 10),
      videoRecord(2, "v1", null),
      videoRecord(3, "v2", 10),
      { ...videoRecord(4, "m1", null), mediaKind: "music" } as DownloadRecord,
    ];
    const shown = visibleDownloadedVideos(list, true);
    expect(shown.map((r) => [r.id, r.videoId])).toEqual([
      [2, "v1"],
      [3, "v2"],
    ]);
  });
});
