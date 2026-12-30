import { sessionStore } from "../lib/storage/profileStorage";
import { create } from "zustand";
import { shouldRecordWatchHistory } from "../lib/deepFlow";

/** The video and music players each keep their own, since both can play at once. */
export type PlaySurface = "video" | "music";

/**
 * Which items were started with "Play incognito" (#1135), so nothing about them is saved.
 *
 * Kept by id rather than as a switch: a player saves where an item stopped after the next one has
 * taken over, and by then a switch would already be off. Never written to disk: session storage
 * only carries it over a page reload, which opens the same video again.
 */
interface PrivatePlays {
  /** Oldest first. */
  ids: readonly string[];
  /** What autoplay, the queue or a radio brings next is private too, until the user starts something. */
  continues: boolean;
}

/** Room for a long radio; past it the oldest are forgotten. */
const MAX_IDS = 256;

const NONE: PrivatePlays = { ids: [], continues: false };
const RELOAD_KEY = "flow_private_plays";

function beforeReload(): Record<PlaySurface, PrivatePlays> {
  try {
    const saved = JSON.parse(sessionStore.getItem(RELOAD_KEY) ?? "null") as Record<PlaySurface, PrivatePlays> | null;
    if (saved && Array.isArray(saved.video?.ids) && Array.isArray(saved.music?.ids)) return saved;
  } catch {
    // Unreadable, or no session storage: nothing was private.
  }
  return { video: NONE, music: NONE };
}

export const usePrivatePlayStore = create<Record<PlaySurface, PrivatePlays>>(beforeReload);

usePrivatePlayStore.subscribe((state) => {
  try {
    sessionStore.setItem(RELOAD_KEY, JSON.stringify(state));
  } catch {
    // Private plays then last until the next reload.
  }
});

export function isPrivatePlay(surface: PlaySurface, id: string | null | undefined): boolean {
  return !!id && usePrivatePlayStore.getState()[surface].ids.includes(id);
}

export function useIsPrivatePlay(surface: PlaySurface, id: string | null | undefined): boolean {
  return usePrivatePlayStore((state) => !!id && state[surface].ids.includes(id));
}

/** Whether a play of `id` goes into watch history: never one started incognito. */
export function recordsPlay(surface: PlaySurface, id: string): boolean {
  return shouldRecordWatchHistory() && !isPrivatePlay(surface, id);
}

function set(surface: PlaySurface, plays: PrivatePlays) {
  usePrivatePlayStore.setState({ [surface]: plays });
}

function markPrivate(surface: PlaySurface, id: string) {
  const { ids } = usePrivatePlayStore.getState()[surface];
  set(surface, { ids: [...ids.filter((other) => other !== id), id].slice(-MAX_IDS), continues: true });
}

/** Records plays of `id` from here on, and whatever follows it. */
export function stopPrivatePlay(surface: PlaySurface, id: string | null | undefined) {
  const { ids, continues } = usePrivatePlayStore.getState()[surface];
  if (!continues && !(id && ids.includes(id))) return;
  set(surface, { ids: ids.filter((other) => other !== id), continues: false });
}

const startingPrivately: Record<PlaySurface, boolean> = { video: false, music: false };

/** Runs `start`, which starts a player, privately or not. Anything started without this is recorded. */
export function startPlay<T>(surface: PlaySurface, privately: boolean, start: () => T): T {
  const before = startingPrivately[surface];
  startingPrivately[surface] = privately;
  try {
    return start();
  } finally {
    startingPrivately[surface] = before;
  }
}

/** For the players: `id` was started, by the user or on their behalf. */
export function notePlayStarted(surface: PlaySurface, id: string | null | undefined) {
  if (id && startingPrivately[surface]) markPrivate(surface, id);
  else stopPrivatePlay(surface, id);
}

/**
 * For the players: the current item is `id` now. After a private one, what follows is private as
 * well; after a recorded one, an item played incognito earlier is recorded too.
 */
export function notePlayReached(surface: PlaySurface, id: string | null | undefined) {
  if (!id) return;
  const { ids, continues } = usePrivatePlayStore.getState()[surface];
  if (!continues) stopPrivatePlay(surface, id);
  else if (!ids.includes(id)) markPrivate(surface, id);
}
