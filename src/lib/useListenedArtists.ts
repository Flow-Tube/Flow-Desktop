import { useEffect, useState } from 'react';

import { getListenedMusicArtists } from './api/music';
import type { ArtistItem } from '../types/music';

const NONE: ReadonlySet<string> = new Set();

/** Which of these artists you listen to, by id. A failure only leaves the label off. */
export function useListenedArtists(artists: ArtistItem[] | undefined): ReadonlySet<string> {
  const [listened, setListened] = useState(NONE);

  useEffect(() => {
    setListened(NONE);
    if (!artists?.length) return;
    let cancelled = false;
    void getListenedMusicArtists(artists)
      .then((ids) => {
        if (!cancelled) setListened(new Set(ids));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [artists]);

  return listened;
}
