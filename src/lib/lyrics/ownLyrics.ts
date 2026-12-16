import { deleteOwnLyrics as deleteStored, getOwnLyrics, putOwnLyrics } from "../api/lyrics";
import { parseOfflineLyrics } from "./offline";
import { getLyricsSourceChoice, setLyricsSourceChoice } from "./sourceChoice";
import type { LyricsEntry } from "./types";

// What each song's saved text is, null for none, so a lookup asks the backend once per song.
const known = new Map<string, string | null>();

/** Forgets what was read, for tests. */
export function forgetOwnLyrics(): void {
  known.clear();
}

/** The song's own lyrics as LRC text, or null when the user saved none. */
export async function ownLyricsText(videoId: string): Promise<string | null> {
  if (known.has(videoId)) return known.get(videoId) ?? null;
  try {
    const text = (await getOwnLyrics(videoId))?.trim() || null;
    known.set(videoId, text);
    return text;
  } catch {
    // Unreadable here only means this lookup goes to the sources; the next one asks again.
    return null;
  }
}

/** The song's own lyrics, unless the user picked another source for it. */
export async function ownLyricsShown(videoId: string): Promise<LyricsEntry[] | null> {
  const choice = getLyricsSourceChoice(videoId);
  if (choice === "online" || choice === "downloaded") return null;
  const text = await ownLyricsText(videoId);
  if (!text) return null;
  const entries = parseOfflineLyrics(text);
  return entries.length > 0 ? entries : null;
}

/** Saves the text as the song's lyrics and shows them from now on, ahead of every source. */
export async function saveOwnLyrics(videoId: string, text: string): Promise<void> {
  await putOwnLyrics(videoId, text);
  known.set(videoId, text.trim() || null);
  setLyricsSourceChoice(videoId, null);
}

export async function deleteOwnLyrics(videoId: string): Promise<void> {
  await deleteStored(videoId);
  known.set(videoId, null);
}
