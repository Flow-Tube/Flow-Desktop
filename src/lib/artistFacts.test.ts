import { describe, expect, it } from 'vitest';

import type { ArtistFacts } from '../types/music';
import { artistFigures, siteName } from './artistFacts';

const facts = (over: Partial<ArtistFacts>): ArtistFacts => ({
  isPerson: false,
  place: null,
  beginDate: null,
  genres: [],
  links: [],
  listeners: null,
  scrobbles: null,
  ...over,
});

describe('artistFigures', () => {
  it('shows only what is known', () => {
    expect(artistFigures(null, null)).toEqual([]);
    expect(artistFigures(39_498_524_306, null)).toEqual([{ label: 'Total views', value: '39.5B' }]);
    expect(artistFigures(null, facts({ listeners: 5_000_000, scrobbles: 0 }))).toEqual([
      { label: 'Last.fm listeners', value: '5M' },
    ]);
  });

  it('words the place by what is known of the start', () => {
    const label = (over: Partial<ArtistFacts>) => artistFigures(null, facts({ place: 'Paris', ...over }))[0]?.label;
    expect(label({})).toBe('From');
    expect(label({ beginDate: '1993' })).toBe('Formed 1993');
    expect(label({ beginDate: '1993-05', isPerson: true })).toBe('Born 1993');
    expect(label({ beginDate: '1993-05-02', isPerson: true })).toMatch(/^Born .*1993/);
  });
});

describe('siteName', () => {
  it('names the sites it knows and falls back to the address', () => {
    expect(siteName('https://www.instagram.com/a')).toBe('Instagram');
    expect(siteName('https://artist.bandcamp.com/')).toBe('Bandcamp');
    expect(siteName('https://en.wikipedia.org/wiki/A')).toBe('Wikipedia');
    expect(siteName('https://notx.com/a')).toBe('notx.com');
    expect(siteName('nonsense')).toBe('nonsense');
  });
});
