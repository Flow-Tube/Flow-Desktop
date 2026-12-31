import { describe, expect, it } from 'vitest';

import type { SongItem } from '../types/music';
import { mergePopularSongs } from './popularSongs';

const song = (id: string, album: string | null = null) =>
  ({ id, videoId: id, title: id, album: album ? { name: album, id: album } : null }) as SongItem;

describe('mergePopularSongs', () => {
  it('keeps the richer page rows in the longer order, each song once', () => {
    const merged = mergePopularSongs([song('b', 'B'), song('z', 'Z')], [song('a'), song('b'), song('c')]);
    expect(merged.map((item) => item.id)).toEqual(['a', 'b', 'c', 'z']);
    expect(merged[1]?.album?.name).toBe('B');
  });

  it('keeps the page alone when there is no longer list', () => {
    expect(mergePopularSongs([song('a')], [])).toEqual([song('a')]);
  });
});
