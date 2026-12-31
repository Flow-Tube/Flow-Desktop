import { getMusicArtistPage, getMusicArtistPopularSongs } from './api/music';
import { artistMixQueue } from './artistMix';
import { mergePopularSongs } from './popularSongs';
import { segmentArtistPage } from './useArtistPage';
import type { SongItem } from '../types/music';

export type ArtistStart = 'play' | 'shuffle' | 'radio';

/**
 * The queue Play, Shuffle or Radio starts from a search result. A search card carries no queue of
 * its own, so the artist page (usually cached) supplies the same one its header plays: Play is the
 * popular songs. Empty when the artist has none, so the caller can open the artist page instead.
 */
export async function artistTopResultMix(artistId: string, kind: ArtistStart): Promise<SongItem[]> {
  const page = await getMusicArtistPage(artistId, { preferCached: true });
  if (kind === 'play') {
    const { topSongs } = segmentArtistPage(page);
    if (topSongs.length === 0) return [];
    const popular = await getMusicArtistPopularSongs(artistId, topSongs.map((song) => song.videoId ?? song.id)).catch(() => []);
    return mergePopularSongs(topSongs, popular);
  }
  const target = kind === 'shuffle' ? page.shuffle : page.radio;
  return target ? artistMixQueue(target) : [];
}
