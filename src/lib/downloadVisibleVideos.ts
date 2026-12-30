import type { DownloadRecord } from "./api/downloads";

/**
 * Picks which saved video download records to display on the Downloads page.
 *
 * - Under `"all"` (with no search query), standalone videos appear in the Videos section while
 *   playlist downloads stay grouped under Playlists (opening a playlist shows all its videos offline).
 * - Under `"videos"` or while searching, every downloaded video is included — including videos
 *   downloaded as part of a playlist — deduplicated by `videoId` (preferring standalone entries).
 */
export function visibleDownloadedVideos(
  records: readonly DownloadRecord[],
  includeCollectionVideos: boolean,
): DownloadRecord[] {
  const videos = records.filter((record) => record.mediaKind === "video");
  if (!includeCollectionVideos) {
    return videos.filter((record) => record.collectionDbId == null);
  }
  const seen = new Set<string>();
  const result: DownloadRecord[] = [];
  // Prefer standalone records first when the same video exists both standalone and in a playlist.
  const ordered = [
    ...videos.filter((record) => record.collectionDbId == null),
    ...videos.filter((record) => record.collectionDbId != null),
  ];
  for (const record of ordered) {
    const key = record.videoId ?? `id:${record.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(record);
  }
  return result;
}
