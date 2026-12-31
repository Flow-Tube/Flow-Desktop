import { useEffect, useMemo, useState } from 'react';

import { getMusicArtistPopularSongs } from './api/music';
import type { SongItem } from '../types/music';

const idOf = (song: SongItem) => song.videoId ?? song.id;

/**
 * The longer list, with the page's own row wherever it has one, since that names the album and links
 * the artists. Songs only the page lists go last.
 */
export function mergePopularSongs(page: SongItem[], popular: SongItem[]): SongItem[] {
  const known = new Map(page.map((song) => [idOf(song), song]));
  const listed = new Set(popular.map(idOf));
  return [...popular.map((song) => known.get(idOf(song)) ?? song), ...page.filter((song) => !listed.has(idOf(song)))];
}

/** The artist's popular songs: the page's five at once, then up to 20. A failure keeps the five. */
export function usePopularSongs(artist: { id: string; title: string } | undefined, page: SongItem[] | undefined): SongItem[] {
  const [popular, setPopular] = useState<{ page: SongItem[]; songs: SongItem[] } | null>(null);
  const id = artist?.id;
  const title = artist?.title;

  useEffect(() => {
    if (!id || !page?.length) return;
    let cancelled = false;
    void getMusicArtistPopularSongs(id, page.map(idOf))
      .then((songs) => {
        if (cancelled) return;
        // The list names artists without linking them; the page's own artist is known.
        const linked = songs.map((song) => ({
          ...song,
          artists: song.artists.map((credit) => (credit.name === title ? { ...credit, id } : credit)),
        }));
        setPopular({ page, songs: linked });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id, title, page]);

  return useMemo(
    () => (popular && popular.page === page ? mergePopularSongs(popular.page, popular.songs) : page ?? []),
    [popular, page],
  );
}
