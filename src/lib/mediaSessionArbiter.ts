/**
 * One owner for `navigator.mediaSession`, so the music player and the video
 * player stop overwriting each other's OS controls. Each registers while it has
 * something loaded; whichever started playing last owns the media keys and the
 * Now Playing card, and starting one pauses the other.
 */

import { recordPlayerEvent } from "./playerDiagnostics";

export type MediaSessionOwner = "music" | "video";

export interface MediaPosition {
  position: number;
  duration: number;
  playbackRate?: number;
}

export interface MediaSessionClient {
  metadata: () => MediaMetadataInit | null;
  isPlaying: () => boolean;
  position: () => MediaPosition | null;
  actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>>;
  /** Called when the other player starts, since only one plays at a time. */
  pause: () => void;
}

const ACTIONS: MediaSessionAction[] = [
  "play",
  "pause",
  "stop",
  "previoustrack",
  "nexttrack",
  "seekto",
  "seekforward",
  "seekbackward",
];

/** The OS scrubber only needs about one update a second. */
const POSITION_INTERVAL_MS = 1_000;

const clients = new Map<MediaSessionOwner, MediaSessionClient>();
let owner: MediaSessionOwner | null = null;
let positionWrittenAt = 0;
/**
 * WebKit pauses through the system controls when the Mac sleeps and plays through them on wake,
 * even for a player that was already paused (#890). No person sends that Pause: a toggle key
 * becomes Play while the state is paused, and Now Playing only offers Play. So a Pause to a paused
 * player marks the Play that ends the interruption, and that one Play is ignored.
 */
let interruptedWhilePaused: MediaSessionOwner | null = null;

const mediaSession = (): MediaSession | null =>
  typeof navigator !== "undefined" && "mediaSession" in navigator ? navigator.mediaSession : null;

function writePosition(session: MediaSession, client: MediaSessionClient | null): void {
  positionWrittenAt = Date.now();
  if (typeof session.setPositionState !== "function") return;
  const state = client?.position();
  try {
    if (!state || !Number.isFinite(state.duration) || state.duration <= 0) {
      session.setPositionState();
      return;
    }
    session.setPositionState({
      duration: state.duration,
      position: Math.min(Math.max(0, state.position), state.duration),
      playbackRate: state.playbackRate ?? 1,
    });
  } catch {
    // A stream that reports no usable length has no position to show.
  }
}

/** Notes in the diagnostics log what started or stopped a player, since a system Play looks like a click (#890). */
function logged(name: MediaSessionOwner, source: string, action: MediaSessionAction): void {
  if (action === "play" || action === "pause" || action === "stop") {
    recordPlayerEvent(`${name} ${action} from ${source} (window ${document.visibilityState})`);
  }
}

function fromSystem(
  name: MediaSessionOwner,
  client: MediaSessionClient,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler,
  details: MediaSessionActionDetails,
): void {
  const paused = !client.isPlaying();
  if (action === "pause" && paused) {
    interruptedWhilePaused = name;
    recordPlayerEvent(`${name} paused by the system while already paused (window ${document.visibilityState})`);
    return;
  }
  const endsInterruption = action === "play" && paused && interruptedWhilePaused === name;
  interruptedWhilePaused = null;
  if (endsInterruption) {
    recordPlayerEvent(`${name} stays paused: the system's Play ended its own pause (window ${document.visibilityState})`);
    return;
  }
  logged(name, "the system media controls", action);
  handler(details);
}

function apply(client: MediaSessionClient | null): void {
  const session = mediaSession();
  if (!session) return;
  const name = owner;
  for (const action of ACTIONS) {
    const handler = client?.actions[action];
    try {
      session.setActionHandler(
        action,
        handler && name ? (details) => fromSystem(name, client, action, handler, details) : null,
      );
    } catch {
      // Some WebViews expose Media Session but not every action.
    }
  }
  try {
    const metadata = client?.metadata();
    session.metadata = metadata ? new MediaMetadata(metadata) : null;
  } catch {
    // An artwork entry the WebView rejects leaves the old card up.
  }
  session.playbackState = client ? (client.isPlaying() ? "playing" : "paused") : "none";
  writePosition(session, client);
}

/** Registers a player that has something loaded; returns the unregister call. */
export function registerMediaSessionClient(name: MediaSessionOwner, client: MediaSessionClient): () => void {
  clients.set(name, client);
  if (owner === null || owner === name) {
    owner = name;
    apply(client);
  }
  return () => {
    if (clients.get(name) !== client) return;
    clients.delete(name);
    if (interruptedWhilePaused === name) interruptedWhilePaused = null;
    if (owner !== name) return;
    // The other player, if it still has something loaded, gets the keys back.
    const next = clients.entries().next().value;
    owner = next?.[0] ?? null;
    apply(next?.[1] ?? null);
  };
}

let claimListener: (() => void) | null = null;

/** Told whenever a player here starts, so other Flow windows can pause theirs. */
export function setMediaSessionClaimListener(listener: (() => void) | null): void {
  claimListener = listener;
}

/** A player started: it takes the OS controls and the other one pauses. */
export function claimMediaSession(name: MediaSessionOwner): void {
  const client = clients.get(name);
  if (!client) return;
  interruptedWhilePaused = null;
  for (const [other, rival] of clients) {
    if (other !== name && rival.isPlaying()) rival.pause();
  }
  owner = name;
  apply(client);
  claimListener?.();
}

/** Another window started playing: everything here pauses. */
export function pauseAllMediaSessionClients(): void {
  for (const client of clients.values()) {
    if (client.isPlaying()) client.pause();
  }
}

export type MediaCommand = "toggle" | "next" | "previous";

/**
 * Runs a global key or tray click on whichever player owns the OS controls here.
 * False when nothing here is loaded.
 */
export function runMediaCommand(command: MediaCommand): boolean {
  const name = owner;
  const client = name ? clients.get(name) : undefined;
  if (!name || !client) return false;
  interruptedWhilePaused = null;
  const action: MediaSessionAction =
    command === "next" ? "nexttrack" : command === "previous" ? "previoustrack" : client.isPlaying() ? "pause" : "play";
  logged(name, "a media key or the tray", action);
  client.actions[action]?.({ action });
  return true;
}

/**
 * Publishes the owner's state again after a pause, a track change or new
 * metadata. Handlers are re-registered too, since a WebView can drop them.
 */
export function refreshMediaSession(name: MediaSessionOwner): void {
  if (owner === name) apply(clients.get(name) ?? null);
}

/**
 * Re-synchronizes `playbackState` and position when the underlying media element transitions
 * (e.g. `playing` after resuming from an external Bluetooth/PlayOn controller). When
 * `forceRecommit` is true and the session already reports `"playing"`, briefly toggling through
 * `"paused"` forces WebKit on iOS to flush `MPNowPlayingPlaybackStatePlaying` to the Lock Screen.
 */
export function syncMediaPlaybackState(name: MediaSessionOwner, forceRecommit = false): void {
  const session = mediaSession();
  const client = clients.get(name) ?? null;
  if (!session || !client) return;
  if (owner !== name) {
    if (client.isPlaying()) claimMediaSession(name);
    return;
  }
  const desired: MediaSessionPlaybackState = client.isPlaying() ? "playing" : "paused";
  if (forceRecommit && desired === "playing" && session.playbackState === "playing") {
    session.playbackState = "paused";
  }
  session.playbackState = desired;
  writePosition(session, client);
}

/** Feeds the OS scrubber from the player's own clock, at most once a second. */
export function reportMediaPosition(name: MediaSessionOwner): void {
  const session = mediaSession();
  if (!session || owner !== name || Date.now() - positionWrittenAt < POSITION_INTERVAL_MS) return;
  const client = clients.get(name) ?? null;
  if (client) {
    const desired: MediaSessionPlaybackState = client.isPlaying() ? "playing" : "paused";
    if (session.playbackState !== desired) session.playbackState = desired;
  }
  writePosition(session, client);
}
