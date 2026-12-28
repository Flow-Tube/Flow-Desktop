import { describe, expect, it } from 'vitest';

import type { SongItem } from '../types/music';
import { dailyMixId, dailyMixRoute, localDayKey, mixFromRoute, orderSongsForDay } from './musicMixes';

function song(id: string): SongItem {
  return {
    id,
    videoId: id,
    title: `Song ${id}`,
    artists: [{ name: 'Artist', id: null }],
    album: null,
    duration: 180,
    musicVideoType: null,
    thumbnail: '',
    explicit: false,
    playlistId: null,
    params: null,
  };
}

describe('dailyMixId', () => {
  it('keeps a local mix route stable when seed order changes', () => {
    const first = dailyMixId({ label: 'Evening', seedTrackIds: ['a', 'b', 'c'] });
    const reordered = dailyMixId({ label: 'Evening', seedTrackIds: ['c', 'a', 'b'] });
    const different = dailyMixId({ label: 'Evening', seedTrackIds: ['a', 'b', 'd'] });
    expect(reordered).toBe(first);
    expect(different).not.toBe(first);
    expect(first).toMatch(/^mix-[a-z0-9]+$/);
  });
});

describe('daily mix routes', () => {
  it('round-trip the label and seeds so the link survives brain changes', () => {
    const mix = { label: 'Rock & roll', seedTrackIds: ['a', 'b', 'c', 'd'] };
    const route = dailyMixRoute(mix);
    expect(route.startsWith(`/music/mix/${dailyMixId(mix)}?`)).toBe(true);
    const search = new URLSearchParams(route.split('?')[1]);
    expect(mixFromRoute(search)).toEqual({ label: 'Rock & roll', seedTrackIds: ['a', 'b', 'c'] });
  });

  it('rejects routes without seeds', () => {
    expect(mixFromRoute(new URLSearchParams('label=Only'))).toBeNull();
  });
});

describe('daily mix rotation', () => {
  it('formats local calendar dates as YYYY-MM-DD', () => {
    expect(localDayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(localDayKey(new Date(2026, 11, 28))).toBe('2026-12-28');
  });

  it('stays deterministic within the same day and rotates across days', () => {
    const songs = Array.from({ length: 10 }, (_, idx) => song(`s${idx}`));
    const day1a = orderSongsForDay(songs, '2026-12-28').map((s) => s.id);
    const day1b = orderSongsForDay(songs, '2026-12-28').map((s) => s.id);
    const day2 = orderSongsForDay(songs, '2026-12-29').map((s) => s.id);

    expect(day1a).toEqual(day1b);
    expect(day1a).not.toEqual(day2);
    expect([...day2].sort()).toEqual([...day1a].sort());
  });
});
