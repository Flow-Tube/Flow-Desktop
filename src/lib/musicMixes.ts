import { getMusicRelatedTyped } from './api/music';
import { audioMusicOnly, ranked } from './musicRecall';
import { profileStorage } from './storage/profileStorage';
import type { DailyMixSeed, SongItem } from '../types/music';

const MIX_SEEDS = 3;
const DAILY_MIX_CACHE_KEY = 'flow_daily_mix_cache_v1';
const DAILY_MIX_CACHE_MAX_SONGS = 25;

export interface CachedDailyMix {
  day: string;
  label: string;
  songs: SongItem[];
}

export function readCachedDailyMix(dayKey = localDayKey()): CachedDailyMix | null {
  try {
    const raw = profileStorage.getItem(DAILY_MIX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedDailyMix>;
    if (parsed.day !== dayKey || !Array.isArray(parsed.songs) || parsed.songs.length === 0) return null;
    const songs = parsed.songs.filter((s): s is SongItem => Boolean(s && (s.videoId || s.id) && s.title));
    if (songs.length === 0) return null;
    return {
      day: dayKey,
      label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label : 'Daily Mix',
      songs,
    };
  } catch {
    return null;
  }
}

export function writeCachedDailyMix(label: string, songs: SongItem[], dayKey = localDayKey()): void {
  if (songs.length === 0) return;
  try {
    const payload: CachedDailyMix = {
      day: dayKey,
      label: label.trim() || 'Daily Mix',
      songs: songs.slice(0, DAILY_MIX_CACHE_MAX_SONGS),
    };
    profileStorage.setItem(DAILY_MIX_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Storage quota or unavailable storage should never interrupt playback.
  }
}

export function clearCachedDailyMix(): void {
  try {
    profileStorage.removeItem(DAILY_MIX_CACHE_KEY);
  } catch {
    // ignore
  }
}

/** Local calendar date key (`YYYY-MM-DD`) so Daily Mixes rotate every new day in the user's timezone. */
export function localDayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fnv1a(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

/** 32-bit FNV-1a + Murmur3 fmix32 avalanche so adjacent dates diverge cleanly. */
function dailyHash32(input: string): number {
  let h = fnv1a(input);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministically rotates a ranked song pool for `dayKey` while still favoring stronger tracks
 * near the top, so Daily Mixes feel fresh each calendar day without changing mid-day.
 */
export function orderSongsForDay(songs: SongItem[], dayKey = localDayKey()): SongItem[] {
  if (songs.length <= 1) return songs;
  return songs
    .map((song, rank) => {
      const id = song.videoId ?? song.id;
      const rankWeight = 1 / (1 + rank * 0.05);
      const jitter = 0.35 + (dailyHash32(`${dayKey}|${id}`) / 0xffffffff) * 1.3;
      return { song, score: rankWeight * jitter };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.song);
}

export function dailyMixId(mix: DailyMixSeed): string {
  const key = [...mix.seedTrackIds].sort().join('|');
  return `mix-${fnv1a(key).toString(36)}`;
}

/**
 * The route carries the label and seeds, so a mix link keeps working after the
 * brain regroups its clusters. Local ids never reach Innertube.
 */
export function dailyMixRoute(mix: DailyMixSeed): string {
  const query = new URLSearchParams({
    label: mix.label,
    seeds: mix.seedTrackIds.slice(0, MIX_SEEDS).join(','),
  });
  return `/music/mix/${dailyMixId(mix)}?${query}`;
}

export function mixFromRoute(search: URLSearchParams): DailyMixSeed | null {
  const seedTrackIds = (search.get('seeds') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  const label = search.get('label')?.trim();
  return label && seedTrackIds.length ? { label, seedTrackIds } : null;
}

export async function expandDailyMix(mix: DailyMixSeed, dayKey = localDayKey()): Promise<SongItem[]> {
  const pages = await Promise.all(mix.seedTrackIds.slice(0, MIX_SEEDS)
    .map((id) => getMusicRelatedTyped(id).catch(() => null)));
  const pool = await ranked(audioMusicOnly(pages.flatMap((page) => page?.songs ?? [])), 'discover');
  return orderSongsForDay(pool, dayKey);
}
