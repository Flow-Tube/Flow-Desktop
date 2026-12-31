import { describe, expect, it } from 'vitest';

import type { AlbumItem } from '../types/music';
import { latestRelease } from './latestRelease';

const album = (browseId: string, year: number | null) => ({ browseId, year }) as AlbumItem;

describe('latestRelease', () => {
  it('takes the newest year across both shelves', () => {
    const latest = latestRelease([album('a', 2025)], [album('s1', 2026), album('s2', 2026)], 2026);
    expect(latest).toEqual({ release: album('s1', 2026), isSingle: true });
  });

  it('prefers the album when both are from the same year', () => {
    expect(latestRelease([album('a', 2026)], [album('s', 2026)], 2026)?.release.browseId).toBe('a');
  });

  it('is empty when nothing is recent or dated', () => {
    expect(latestRelease([album('a', 2024), album('b', null)], [], 2026)).toBeNull();
  });
});
