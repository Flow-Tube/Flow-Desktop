import { useEffect, useState, type RefObject } from 'react';

import { getMusicArtistFacts } from './api/music';
import { getString } from './i18n/index';
import { createSessionLookup, useSessionLookup } from './sessionLookup';
import { SETTINGS } from './settings/schema';
import { formatAirDate } from './titles/format';
import { useBoolPref } from './usePreference';
import { formatCount } from './utils';
import type { ArtistFacts } from '../types/music';

/** An id and a name in one lookup key; ids have no spaces. */
const SEPARATOR = ' ';

const lookup = createSessionLookup((key) => {
  const [id = '', ...name] = key.split(SEPARATOR);
  return getMusicArtistFacts(id, name.join(SEPARATOR));
}, {
  label: 'artist facts',
  rememberAbsent: false,
  limit: 64,
});

/** The artist's facts, asked for once `section` is on screen and only while the setting is on. */
export function useArtistFacts(id: string, name: string, section: RefObject<Element | null>): ArtistFacts | null {
  const [enabled] = useBoolPref(SETTINGS.MUSIC_ARTIST_FACTS);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = section.current;
    if (!enabled || seen || !element) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, seen, section]);

  return useSessionLookup(lookup, enabled && seen && name ? `${id}${SEPARATOR}${name}` : null);
}

export interface ArtistFigure {
  label: string;
  value: string;
}

export function artistFigures(totalViews: number | null, facts: ArtistFacts | null): ArtistFigure[] {
  const figures: ArtistFigure[] = [];
  const count = (value: number | null | undefined, label: string) => {
    if (value) figures.push({ label, value: formatCount(value) });
  };
  count(totalViews, getString('music_artist_total_views'));
  if (facts?.place) {
    const began = formatAirDate(facts.beginDate) ?? facts.beginDate?.slice(0, 4);
    figures.push({
      value: facts.place,
      label: began
        ? getString(facts.isPerson ? 'music_artist_born' : 'music_artist_formed', began)
        : getString('music_artist_origin'),
    });
  }
  count(facts?.listeners, getString('music_artist_lastfm_listeners'));
  count(facts?.scrobbles, getString('music_artist_lastfm_scrobbles'));
  return figures;
}

const SITE_NAMES: Record<string, string> = {
  'bandcamp.com': 'Bandcamp',
  'creativecommons.org': 'Creative Commons',
  'facebook.com': 'Facebook',
  'instagram.com': 'Instagram',
  'soundcloud.com': 'SoundCloud',
  'threads.net': 'Threads',
  'tiktok.com': 'TikTok',
  'twitter.com': 'X',
  'vk.com': 'VK',
  'weibo.com': 'Weibo',
  'wikipedia.org': 'Wikipedia',
  'x.com': 'X',
};

/** The site a link goes to, by name when it is a known one. */
export function siteName(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
  const known = Object.keys(SITE_NAMES).find((site) => host === site || host.endsWith(`.${site}`));
  return known ? SITE_NAMES[known]! : host;
}
