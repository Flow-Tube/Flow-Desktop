import type { RefObject } from "react";

import { getMusicQueue } from "./api/music";
import { useNearViewport } from "./nearViewport";
import { createSessionLookup, useSessionLookup } from "./sessionLookup";
import { isYoutubeVideoId } from "./thumbnails";
import type { SongItem } from "../types/music";

/** Rows that come near the screen together share one request. */
const COLLECT_MS = 60;
const MAX_PER_REQUEST = 50;
const REMEMBERED_SONGS = 2000;

interface Waiting {
  resolve: (seconds: number | null) => void;
  reject: (error: unknown) => void;
}

let waiting = new Map<string, Waiting>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function request(batch: Map<string, Waiting>) {
  try {
    const { items } = await getMusicQueue([...batch.keys()]);
    const seconds = new Map(items.map((song) => [song.videoId ?? song.id, song.duration]));
    for (const [id, { resolve }] of batch) resolve(seconds.get(id) ?? null);
  } catch (error) {
    for (const { reject } of batch.values()) reject(error);
  }
}

function flush() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const batch = waiting;
  waiting = new Map();
  if (batch.size > 0) void request(batch);
}

function askForDuration(videoId: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    waiting.set(videoId, { resolve, reject });
    if (waiting.size >= MAX_PER_REQUEST) flush();
    else timer ??= setTimeout(flush, COLLECT_MS);
  });
}

const durations = createSessionLookup<number>(askForDuration, {
  label: "song length",
  rememberAbsent: true,
  limit: REMEMBERED_SONGS,
});

/**
 * A song's length in seconds, asked for when its list came without one: YouTube Music
 * leaves it out of artist pages, Quick picks, charts and related songs.
 */
export function useTrackDuration(track: SongItem, nearRef: RefObject<Element | null>): number | null {
  const id = track.videoId ?? track.id;
  const missing = !track.duration && isYoutubeVideoId(id);
  const known = missing ? durations.peek(id) : undefined;
  const near = useNearViewport(nearRef, missing && known === undefined);
  const answered = useSessionLookup(durations, missing && near ? id : null);
  return track.duration || known || answered;
}
