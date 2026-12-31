import type { AlbumItem } from '../types/music';

export interface LatestRelease {
  release: AlbumItem;
  isSingle: boolean;
}

/**
 * The newest release by year, or null when nothing is from this year or last. Each shelf lists
 * newest first, so its first item of a year is that year's latest; between shelves the album wins.
 */
export function latestRelease(albums: AlbumItem[], singles: AlbumItem[], thisYear: number): LatestRelease | null {
  let latest: LatestRelease | null = null;
  const consider = (release: AlbumItem, isSingle: boolean) => {
    if (!release.year || release.year < thisYear - 1) return;
    if (!latest || release.year > (latest.release.year ?? 0)) latest = { release, isSingle };
  };
  albums.forEach((album) => consider(album, false));
  singles.forEach((single) => consider(single, true));
  return latest;
}
