import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ArtistPage, SongItem } from '../types/music';

const api = vi.hoisted(() => ({
  getMusicArtistPage: vi.fn(),
  getMusicArtistPopularSongs: vi.fn(),
  getMusicWatchQueue: vi.fn(),
}));
vi.mock('./api/music', () => api);

import { artistTopResultMix } from './artistTopResultMix';

const song = (id: string) => ({ type: 'song', id, videoId: id, title: id, artists: [] }) as unknown as SongItem;
const ids = (songs: SongItem[]) => songs.map((item) => item.id);
const page = (songs: SongItem[], over: Partial<ArtistPage> = {}) =>
  ({
    artist: { id: 'UC1', title: 'A', thumbnail: null },
    sections: [{ title: '', kind: 'topSongs', items: songs, moreEndpointBrowseId: null, moreEndpointParams: null }],
    description: null,
    ...over,
  }) as unknown as ArtistPage;

describe('artistTopResultMix', () => {
  beforeEach(() => vi.resetAllMocks());

  it('plays the popular songs, or the page songs when the longer list fails', async () => {
    api.getMusicArtistPage.mockResolvedValue(page([song('a')]));
    api.getMusicArtistPopularSongs.mockResolvedValueOnce([song('a'), song('b')]);
    expect(ids(await artistTopResultMix('UC1', 'play'))).toEqual(['a', 'b']);
    api.getMusicArtistPopularSongs.mockRejectedValueOnce(new Error('offline'));
    expect(ids(await artistTopResultMix('UC1', 'play'))).toEqual(['a']);
  });

  it('has nothing to play for an artist without songs or a station', async () => {
    api.getMusicArtistPage.mockResolvedValue(page([]));
    expect(await artistTopResultMix('UC1', 'play')).toEqual([]);
    expect(await artistTopResultMix('UC1', 'radio')).toEqual([]);
    expect(api.getMusicArtistPopularSongs).not.toHaveBeenCalled();
  });

  it("starts the header's own station", async () => {
    api.getMusicArtistPage.mockResolvedValue(page([song('a')], { radio: { playlistId: 'RDEM', params: 'p' } }));
    api.getMusicWatchQueue.mockResolvedValue({ items: [song('r')] });
    expect(ids(await artistTopResultMix('UC1', 'radio'))).toEqual(['r']);
    expect(api.getMusicWatchQueue).toHaveBeenCalledWith(undefined, 'RDEM', 'p');
  });
});
