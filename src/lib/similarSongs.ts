import { searchMusicTyped } from "./api/music";
import { enc, lyricsGetJson } from "./lyrics/http";
import { musicArtistKey, musicTitleKey } from "./musicVideoMatching";
import { SETTINGS } from "./settings/schema";
import { getSettingValue } from "../store/useAppSettingsStore";
import type { SongItem } from "../types/music";

/**
 * Songs people listen to in the same sitting, from ListenBrainz's open data, for endless radio to mix in.
 * It is asked with the song's title and artist only, and only while the setting is on.
 */
const LABS = "https://labs.api.listenbrainz.org";
const ALGORITHM = "session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30_top_n_listeners_1000";
const PER_CALL = 3;
/** One in this many songs of the radio is a similar one. */
const SIMILAR_EVERY = 4;
const TIMEOUT_MS = 10_000;

interface Recording {
  recording_mbid: string;
  recording_name: string;
  artist_credit_name: string;
}

const songKey = (artist: string, title: string) => `${musicArtistKey(artist)}|${musicTitleKey(title)}`;
const keyOf = (song: SongItem) => songKey(song.artists[0]?.name ?? "", song.title);
const idOf = (song: SongItem) => song.videoId ?? song.id;

async function onYoutubeMusic({ recording_name: title, artist_credit_name: artist }: Recording): Promise<SongItem | null> {
  const found = await searchMusicTyped(`${artist} ${title}`, "songs");
  for (const item of found.sections.flatMap((section) => section.items)) {
    if (item.type === "song" && keyOf(item) === songKey(artist, title)) return item;
  }
  return null;
}

async function lookUp(seed: SongItem, known: SongItem[]): Promise<SongItem[]> {
  const artist = seed.artists[0]?.name ?? "";
  if (!artist || !seed.title) return [];
  const matches = await lyricsGetJson<Recording[]>(`${LABS}/recording-search/json?query=${enc(`${artist} ${seed.title}`)}`);
  const recording = matches.find((match) => songKey(match.artist_credit_name, match.recording_name) === keyOf(seed));
  if (!recording) return [];
  const similar = await lyricsGetJson<Recording[]>(
    `${LABS}/similar-recordings/json?recording_mbids=${enc(recording.recording_mbid)}&algorithm=${ALGORITHM}`,
  );
  const taken = new Set([seed, ...known].map(keyOf));
  const fresh = similar.filter((entry) => {
    const key = songKey(entry.artist_credit_name, entry.recording_name);
    return !taken.has(key) && taken.add(key);
  });
  const songs = await Promise.all(fresh.slice(0, PER_CALL).map((entry) => onYoutubeMusic(entry).catch(() => null)));
  return songs.filter((song): song is SongItem => song !== null);
}

/** Every fourth song a similar one, the radio's own order kept. */
export function blendSimilar(ranked: SongItem[], similar: SongItem[]): SongItem[] {
  const held = new Set(ranked.map(idOf));
  const extra = similar.filter((song) => !held.has(idOf(song)));
  const blended: SongItem[] = [];
  ranked.forEach((song, index) => {
    blended.push(song);
    const next = (index + 1) % (SIMILAR_EVERY - 1) === 0 ? extra.shift() : undefined;
    if (next) blended.push(next);
  });
  return [...blended, ...extra];
}

/** The radio's next songs with a few similar ones among them. Without an answer in time it plays on as it is. */
export async function withSimilarSongs(ranked: SongItem[], seed: SongItem, isAllowed: (song: SongItem) => boolean): Promise<SongItem[]> {
  if (getSettingValue(SETTINGS.MUSIC_RADIO_SIMILAR) !== "true") return ranked;
  const late = new Promise<SongItem[]>((resolve) => setTimeout(() => resolve([]), TIMEOUT_MS));
  const similar = await Promise.race([
    lookUp(seed, ranked).catch((error) => {
      console.warn("Failed to find similar songs", error);
      return [];
    }),
    late,
  ]);
  return blendSimilar(ranked, similar.filter(isAllowed));
}
