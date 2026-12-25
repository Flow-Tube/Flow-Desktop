import type { SongItem } from "../types/music";
import { lastMusicStreamSource } from "./musicStreamResolution";

/** Whether the song is a live stream, a 24/7 radio for instance: it came as a live playlist and has no length. */
export function isOnAir(track: SongItem | null, durationSeconds: number): boolean {
  if (!track || durationSeconds > 0) return false;
  return Boolean(lastMusicStreamSource(track.videoId ?? track.id)?.mimeType.includes("mpegurl"));
}
