import type { ResolvedVideoTarget } from "../store/useAudioOnlyVideoStore";
import { youtubeThumbnailUrl } from "./thumbnails";

/** Live state and controls of the currently active Short on screen (used by iOS Now Playing, PiP & CarPlay). */
export interface ActiveShortSession {
  id: string;
  title: string;
  channelName: string;
  channelId: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number;
  currentTime: number;
  playbackRate: number;
  isPlaying: boolean;
  looping: boolean;
  canGoNext: boolean;
  canGoPrevious: boolean;
  queue: ResolvedVideoTarget[];
  activeIndex: number;
  play: () => void;
  pause: () => void;
  togglePlayPause: () => void;
  seek: (seconds: number) => void;
  next: () => void;
  previous: () => void;
  switchToAudioOnly: () => Promise<boolean>;
}

export interface PendingShortResume {
  videoId: string;
  time: number;
  rate: number;
  createdAt: number;
}

const RESUME_TTL_MS = 15_000;

let activeSession: ActiveShortSession | null = null;
const listeners = new Set<(session: ActiveShortSession | null) => void>();
let pendingResume: PendingShortResume | null = null;
let returnToShortHandler: ((videoId: string, time: number, rate: number) => void) | null = null;

function notify(): void {
  for (const listener of listeners) {
    listener(activeSession);
  }
}

export function getActiveShortSession(): ActiveShortSession | null {
  return activeSession;
}

export function setActiveShortSession(session: ActiveShortSession | null): void {
  activeSession = session;
  notify();
}

export function updateActiveShortSession(
  videoId: string,
  patch: Partial<ActiveShortSession>,
): void {
  if (!activeSession || activeSession.id !== videoId) return;
  activeSession = { ...activeSession, ...patch };
  notify();
}

export function clearActiveShortSession(videoId: string): void {
  if (!activeSession || activeSession.id !== videoId) return;
  activeSession = null;
  notify();
}

export function subscribeActiveShortSession(
  listener: (session: ActiveShortSession | null) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface ShortTargetInput {
  id: string;
  title?: string | null;
  channelName?: string | null;
  channelId?: string | null;
  thumbnailUrl?: string | null;
}

/** Converts a Short item or card summary into a CarPlay / Audio-Only target. */
export function shortItemToAudioTarget(
  short: ShortTargetInput,
  overrides?: {
    title?: string | null;
    channelName?: string | null;
    channelId?: string | null;
    thumbnailUrl?: string | null;
    durationSeconds?: number | null;
  },
): ResolvedVideoTarget {
  const rawTitle = (overrides?.title ?? short.title ?? "").trim();
  const rawChannel = (overrides?.channelName ?? short.channelName ?? "").trim();
  return {
    videoId: short.id,
    title: rawTitle && rawTitle !== "Short" ? rawTitle : rawTitle,
    channelName: rawChannel,
    channelId: overrides?.channelId ?? short.channelId ?? null,
    thumbnailUrl: overrides?.thumbnailUrl ?? short.thumbnailUrl ?? youtubeThumbnailUrl(short.id),
    durationSeconds: overrides?.durationSeconds ?? null,
    isShort: true,
  };
}

/** Records a one-shot handoff position when returning from Audio-Only back to the Short's video. */
export function setPendingShortResume(videoId: string, time: number, rate: number): void {
  pendingResume = {
    videoId,
    time: Math.max(0, time),
    rate: rate > 0 ? rate : 1,
    createdAt: Date.now(),
  };
}

export function consumePendingShortResume(videoId: string): { time: number; rate: number } | null {
  if (!pendingResume || pendingResume.videoId !== videoId) return null;
  const expired = Date.now() - pendingResume.createdAt > RESUME_TTL_MS;
  const entry = pendingResume;
  pendingResume = null;
  return expired ? null : { time: entry.time, rate: entry.rate };
}

/** Registered by `IosCarPlayController` so `useAudioOnlyVideoStore.returnToVideo()` can navigate to `/shorts/:id`. */
export function setReturnToShortHandler(
  handler: ((videoId: string, time: number, rate: number) => void) | null,
): void {
  returnToShortHandler = handler;
}

export function returnToShortVideo(videoId: string, time: number, rate: number): boolean {
  setPendingShortResume(videoId, time, rate);
  if (activeSession?.id === videoId) {
    if (time > 0) activeSession.seek(time);
    activeSession.play();
    return true;
  }
  if (!returnToShortHandler) return false;
  returnToShortHandler(videoId, time, rate);
  return true;
}

/** Resets module state for unit tests. */
export function resetShortSessionForTest(): void {
  activeSession = null;
  pendingResume = null;
  returnToShortHandler = null;
  listeners.clear();
}
