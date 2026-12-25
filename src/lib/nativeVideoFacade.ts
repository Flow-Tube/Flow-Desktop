import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";

/**
 * The native player's stand-in for the page's `<video>` element.
 *
 * While the native AVPlayer (src-tauri/src/ios_player.rs) draws the picture, the player in the page
 * (Player.tsx) still runs everything else: controls, gestures, subtitles, SponsorBlock, chapters, progress
 * saving, autoplay-next. All of that reads and writes the `<video>` element, so while the native player is
 * open the element is made to answer for the native one: its `currentTime`, `paused`, `duration`, ... come
 * from the native state, its `play()`, `pause()` and setters go to the native player, and the events the page
 * listens for (`timeupdate`, `ended`, ...) are fired from what the native side reports. The real element
 * underneath is kept paused.
 *
 * The separate `<audio>` element the page plays higher qualities with is made silent and idle in the same
 * way, since the native stream carries its own sound; it keeps reporting the video's time so the page sees
 * no drift to correct.
 *
 * Everything is set on the element instances, and taken off again on `detachFacade`.
 */

export type NativeState = {
  time: number;
  duration: number;
  rate: number;
  playing: boolean;
  waiting: boolean;
  /** Playback was asked for last, here or on the lock screen, and not a pause. */
  wanted: boolean;
  ready: boolean;
  failed: boolean;
  /** It failed because the server refused its media. */
  refused: boolean;
  error: string;
  ended: boolean;
  width: number;
  height: number;
  bufferedEnd: number;
  /** A live broadcast: no duration, and a window of the stream that moves on. */
  live: boolean;
  seekableStart: number;
  seekableEnd: number;
};

/** Why the native player can't go on with what it plays. */
export type PlaybackFailure = {
  message: string;
  /** The server refused the media, as googlevideo does with a walled visitor: new links can mend it. */
  refused: boolean;
};

export type NativePlayerKind = "video" | "short";

export type FacadeStart = {
  /** Which playback surface owns the native player (defaults to regular watch/mini video). */
  kind?: NativePlayerKind;
  /** CSS selector for the DOM subtree holding the video/audio elements (defaults to `#flow-player-root`). */
  rootSelector?: string;
  /** Where the native player starts, in seconds. */
  time: number;
  /** Whether it plays at once. */
  autoplay: boolean;
  rate: number;
  volume: number;
  muted: boolean;
  /** The native player could not play, or not on. */
  onFailed: (failure: PlaybackFailure) => void;
  /** The native player is gone without being closed from here. */
  onGone: () => void;
};

const POLL_MS = 250;
/** A command is given this long to show in the native state before a mismatch counts as the system's doing. */
const SETTLE_MS = 800;
/** A start that iOS undid by itself, as waking the audio can do, is asked for once more within this time. */
const START_AGAIN_MS = 5000;
/** How long the native player may take to load the video before the page's own player gets it back. */
const LOAD_TIMEOUT_MS = 9000;
/** AVPlayer waits forever for media that doesn't come, without calling it a failure. */
const STALL_TIMEOUT_MS = 20_000;
/** AVPlayer can say it plays while its clock stands still, until it is paused and started again. */
const STANDSTILL_MS = 4000;
const SEEK_DONE_SECONDS = 0.75;
const SEEK_GIVE_UP_MS = 2000;
const DEFAULT_ROOT_SELECTOR = "#flow-player-root";

type SourceSwap = {
  /** The player has the new playlist: until then its reports are still about the old one, which is ready. */
  handedOver: boolean;
  onFailed: (failure: PlaybackFailure) => void;
};

type Facade = {
  kind: NativePlayerKind;
  rootSelector: string;
  video: HTMLVideoElement;
  start: FacadeStart;
  state: NativeState | null;
  attachedAt: number;
  /** The time at the last report or seek, and when that was, to carry on from between reports. */
  time: number;
  timeAt: number;
  fallbackDuration: number;
  /** Whether playback is wanted (what `paused` answers), apart from what the native side last said. */
  intent: boolean;
  commandAt: number;
  /** When playback was last asked for from here, until it was asked for again. */
  startedAt: number | null;
  seek: { target: number; at: number } | null;
  /** Another playlist of the same video is loading. */
  swap: SourceSwap | null;
  /** How far playback and loading had got, and since when neither moved while playback waits. */
  progress: { time: number; bufferedEnd: number; at: number };
  /** Where playback was last seen to move, and when. */
  moved: { time: number; at: number };
  rate: number;
  defaultRate: number;
  videoVolume: number;
  videoMuted: boolean;
  audioVolume: number;
  audioMuted: boolean;
  announced: { waiting: boolean; playing: boolean; ended: boolean };
  polling: boolean;
  timer: number;
  observer: MutationObserver | null;
};

let facade: Facade | null = null;
const silencedAudio = new Set<HTMLAudioElement>();

export function isNativePlayerActive(): boolean {
  return facade !== null;
}

export function nativePlayerKind(): NativePlayerKind | null {
  return facade?.kind ?? null;
}

// ---- the real element underneath ------------------------------------------------------------------

function realGet<T>(element: HTMLMediaElement, name: keyof HTMLMediaElement): T {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name as string);
  return descriptor?.get?.call(element) as T;
}

/** Elements whose next `pause` event comes from `realPause`, not from the person. */
const quietPauses = new WeakSet<HTMLMediaElement>();

// The player reads a `pause` event as the person pausing and pauses again through the stand-in, which
// would stop the native player the moment it took over. The event is queued, so it is caught on its way
// down, before it reaches the element's own listeners.
document.addEventListener(
  "pause",
  (event) => {
    const target = event.target;
    if (!(target instanceof HTMLMediaElement) || !quietPauses.has(target)) return;
    quietPauses.delete(target);
    event.stopImmediatePropagation();
  },
  true,
);

/** Stops the real element underneath without the page hearing of it. */
export function realPause(element: HTMLMediaElement) {
  if (!realGet<boolean>(element, "paused")) quietPauses.add(element);
  try {
    HTMLMediaElement.prototype.pause.call(element);
  } catch {
    quietPauses.delete(element);
  }
}

function define(element: object, name: string, descriptor: PropertyDescriptor) {
  Object.defineProperty(element, name, { configurable: true, ...descriptor });
}

function rootFor(rootSelector: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(rootSelector);
}

function externalAudioIn(rootSelector: string): HTMLAudioElement | null {
  const audio = rootFor(rootSelector)?.querySelector<HTMLAudioElement>("audio") ?? null;
  return audio && audio.getAttribute("src") ? audio : null;
}

function hasExternalAudio(rootSelector: string): boolean {
  return externalAudioIn(rootSelector) != null;
}

/** What the page has set for the volume of the element that carries the sound, read before taking over. */
export function snapshotSettings(
  video: HTMLVideoElement,
  rootSelector = DEFAULT_ROOT_SELECTOR,
): Omit<FacadeStart, "time" | "onFailed" | "onGone" | "kind" | "rootSelector"> {
  const audio = externalAudioIn(rootSelector);
  const source: HTMLMediaElement = audio ?? video;
  return {
    autoplay: !realGet<boolean>(video, "paused"),
    rate: realGet<number>(video, "playbackRate") || 1,
    volume: realGet<number>(source, "volume"),
    muted: realGet<boolean>(source, "muted"),
  };
}

// ---- commands to the native player ------------------------------------------------------------------

/** Serialises play/pause/seek commands so rapid toggles never overtake each other in Rust. */
let commandQueue: Promise<void> = Promise.resolve();

function send(command: string, args?: Record<string, unknown>) {
  commandQueue = commandQueue
    .then(() => invoke(command, args).then(() => {}, () => {}))
    .catch(() => {
      // The next report shows whether it took.
    });
}

function pushVolume(current: Facade) {
  const external = hasExternalAudio(current.rootSelector);
  const volume = external ? current.audioVolume : current.videoVolume;
  const muted = external ? current.audioMuted : current.videoMuted;
  send("native_player_set_volume", { volume, muted: muted || volume === 0 });
}

function emit(current: Facade, name: string) {
  current.video.dispatchEvent(new Event(name));
}

function clamp(value: number, low: number, high: number) {
  return Math.min(Math.max(value, low), high);
}

/** Where the video is now: the last reported time, carried on at the playing speed since then. */
function currentTime(current: Facade): number {
  const state = current.state;
  let time = current.time;
  if (!current.seek && state?.playing) time += ((performance.now() - current.timeAt) / 1000) * (state.rate || current.rate);
  const duration = state && state.duration > 0 ? state.duration : current.fallbackDuration;
  return duration > 0 ? clamp(time, 0, duration) : Math.max(time, 0);
}

function duration(current: Facade): number {
  // What a `<video>` answers for a live stream; the page reads the window from `seekable`.
  if (current.state?.live) return Number.POSITIVE_INFINITY;
  const reported = current.state?.duration ?? 0;
  if (reported > 0) return reported;
  return current.fallbackDuration > 0 ? current.fallbackDuration : Number.NaN;
}

function ranges(start: number, end: number) {
  return {
    length: end > start ? 1 : 0,
    start: () => start,
    end: () => end,
  };
}

function seekable(current: Facade) {
  const state = current.state;
  if (state && state.seekableEnd > state.seekableStart) return ranges(state.seekableStart, state.seekableEnd);
  const total = duration(current);
  return ranges(0, Number.isFinite(total) ? total : 0);
}

// ---- standing in for the elements --------------------------------------------------------------------

const VIDEO_PROPERTIES = [
  "currentTime",
  "duration",
  "paused",
  "ended",
  "seeking",
  "readyState",
  "networkState",
  "buffered",
  "seekable",
  "videoWidth",
  "videoHeight",
  "playbackRate",
  "defaultPlaybackRate",
  "volume",
  "muted",
  "error",
  "play",
  "pause",
] as const;

const AUDIO_PROPERTIES = [
  "currentTime",
  "paused",
  "ended",
  "seeking",
  "readyState",
  "playbackRate",
  "defaultPlaybackRate",
  "volume",
  "muted",
  "play",
  "pause",
] as const;

function standInForVideo(current: Facade) {
  const video = current.video;
  define(video, "currentTime", {
    get: () => currentTime(current),
    set: (value: number) => {
      if (!Number.isFinite(value)) return;
      const total = duration(current);
      const target = Number.isFinite(total) ? clamp(value, 0, total) : Math.max(value, 0);
      const now = performance.now();
      current.seek = { target, at: now };
      current.time = target;
      current.timeAt = now;
      current.announced.ended = false;
      send("native_player_seek", { seconds: target });
      emit(current, "seeking");
      window.setTimeout(() => void poll(), 150);
    },
  });
  define(video, "duration", { get: () => duration(current) });
  define(video, "paused", { get: () => !current.intent });
  define(video, "ended", { get: () => current.state?.ended ?? false });
  define(video, "seeking", { get: () => current.seek !== null });
  define(video, "readyState", {
    get: () => {
      if (!current.state) return realGet<number>(video, "readyState");
      if (!current.state.ready) return 0;
      return current.state.waiting ? 2 : 4;
    },
  });
  define(video, "networkState", { get: () => (current.state?.ready ? 1 : 2) });
  define(video, "buffered", { get: () => ranges(0, current.state?.bufferedEnd ?? 0) });
  define(video, "seekable", { get: () => seekable(current) });
  define(video, "videoWidth", { get: () => current.state?.width ?? 0 });
  define(video, "videoHeight", { get: () => current.state?.height ?? 0 });
  define(video, "playbackRate", {
    get: () => current.rate,
    set: (value: number) => {
      if (!Number.isFinite(value) || value <= 0) return;
      current.rate = value;
      send("native_player_set_rate", { rate: value });
      emit(current, "ratechange");
    },
  });
  define(video, "defaultPlaybackRate", {
    get: () => current.defaultRate,
    set: (value: number) => {
      if (Number.isFinite(value) && value > 0) current.defaultRate = value;
    },
  });
  define(video, "volume", {
    get: () => current.videoVolume,
    set: (value: number) => {
      current.videoVolume = clamp(Number(value) || 0, 0, 1);
      pushVolume(current);
    },
  });
  define(video, "muted", {
    get: () => current.videoMuted,
    set: (value: boolean) => {
      current.videoMuted = Boolean(value);
      pushVolume(current);
    },
  });
  define(video, "error", { get: () => null });
  define(video, "play", {
    value: () => {
      const wasPaused = !current.intent;
      const now = performance.now();
      current.intent = true;
      current.commandAt = now;
      current.startedAt = now;
      if (current.state?.ended) {
        current.time = 0;
        current.timeAt = now;
        current.announced.ended = false;
        send("native_player_seek", { seconds: 0 });
      }
      send("native_player_play");
      if (wasPaused) emit(current, "play");
      return Promise.resolve();
    },
  });
  define(video, "pause", {
    value: () => {
      const wasPlaying = current.intent;
      current.time = currentTime(current);
      current.timeAt = performance.now();
      current.intent = false;
      current.commandAt = current.timeAt;
      send("native_player_pause");
      if (wasPlaying) emit(current, "pause");
    },
  });
}

function standInForAudio(current: Facade, audio: HTMLAudioElement) {
  if (silencedAudio.has(audio)) return;
  silencedAudio.add(audio);
  realPause(audio);
  define(audio, "currentTime", { get: () => currentTime(current), set: () => {} });
  define(audio, "paused", { get: () => !current.intent });
  define(audio, "ended", { get: () => false });
  define(audio, "seeking", { get: () => false });
  define(audio, "readyState", { get: () => 4 });
  define(audio, "playbackRate", { get: () => current.rate, set: () => {} });
  define(audio, "defaultPlaybackRate", { get: () => current.defaultRate, set: () => {} });
  define(audio, "volume", {
    get: () => current.audioVolume,
    set: (value: number) => {
      current.audioVolume = clamp(Number(value) || 0, 0, 1);
      pushVolume(current);
    },
  });
  define(audio, "muted", {
    get: () => current.audioMuted,
    set: (value: boolean) => {
      current.audioMuted = Boolean(value);
      pushVolume(current);
    },
  });
  // The native stream carries the sound: this element must never make any.
  define(audio, "play", { value: () => Promise.resolve() });
  define(audio, "pause", { value: () => {} });
}

function restore(element: object, names: readonly string[]) {
  for (const name of names) {
    try {
      delete (element as Record<string, unknown>)[name];
    } catch {
      // Not ours.
    }
  }
}

/** The elements as they are now: the page can replace its video or audio element at any time. */
function adoptElements(current: Facade) {
  const root = rootFor(current.rootSelector);
  const video = root?.querySelector<HTMLVideoElement>("video") ?? null;
  if (video && video !== current.video) {
    restore(current.video, VIDEO_PROPERTIES);
    current.video = video;
    realPause(video);
    standInForVideo(current);
  }
  if (root) {
    for (const audio of root.querySelectorAll<HTMLAudioElement>("audio")) standInForAudio(current, audio);
  }
  for (const audio of [...silencedAudio]) {
    if (!audio.isConnected) silencedAudio.delete(audio);
  }
}

// ---- following the native player ----------------------------------------------------------------------

/** Tells the page the video buffers, until the next report says otherwise. */
function announceWaiting(current: Facade) {
  if (current.state) current.state = { ...current.state, waiting: true, playing: false };
  if (current.intent && !current.announced.waiting) {
    current.announced.waiting = true;
    emit(current, "waiting");
  }
}

/** Whether playback has waited so long, with nothing new loaded, that nothing will come any more. */
function hasStalled(current: Facade, state: NativeState, now: number): boolean {
  const { progress } = current;
  const moved = state.time !== progress.time || state.bufferedEnd !== progress.bufferedEnd;
  if (moved || !state.waiting || !current.intent) {
    current.progress = { time: state.time, bufferedEnd: state.bufferedEnd, at: now };
    return false;
  }
  return now - progress.at > STALL_TIMEOUT_MS;
}

/** Starts a player again that says it plays but whose clock stands still, from where the picture froze. */
function wakeStandstill(current: Facade, state: NativeState, now: number) {
  const { moved } = current;
  if (state.time !== moved.time || !state.playing || !current.intent || current.seek) {
    current.moved = { time: state.time, at: now };
    return;
  }
  if (now - moved.at < STANDSTILL_MS) return;
  moved.at = now;
  current.commandAt = now;
  send("native_player_pause");
  send("native_player_seek", { seconds: state.time });
  send("native_player_play");
}

function apply(current: Facade, state: NativeState) {
  const now = performance.now();
  const wasReady = current.state?.ready ?? false;
  const prevWidth = current.state?.width ?? 0;
  const prevHeight = current.state?.height ?? 0;

  if (current.swap) {
    const message = state.failed
      ? state.error || "the video could not be played"
      : !state.ready && now - current.attachedAt > LOAD_TIMEOUT_MS
        ? "the video did not load in time"
        : null;
    if (message) {
      const { onFailed } = current.swap;
      current.swap = null;
      onFailed({ message, refused: state.refused });
      return;
    }
    // Until the new playlist is there the page keeps the length, size and time it had, as buffering.
    if (!state.ready) {
      announceWaiting(current);
      return;
    }
    current.swap = null;
    current.commandAt = now;
  }
  current.state = state;

  if (state.failed) {
    current.start.onFailed({ message: state.error || "the video could not be played", refused: state.refused });
    return;
  }
  if (state.refused && !state.playing && !state.waiting && state.ready && !state.ended && current.intent) {
    current.start.onFailed({ message: state.error || "the server refused the media", refused: true });
    return;
  }
  // AVPlayer can sit on a playlist it never loads without reporting a failure.
  if (!state.ready && !wasReady && now - current.attachedAt > LOAD_TIMEOUT_MS) {
    current.start.onFailed({ message: "the video did not load in time", refused: state.refused });
    return;
  }
  if (hasStalled(current, state, now)) {
    current.progress.at = now;
    current.start.onFailed({ message: "nothing more of the video loads", refused: state.refused });
    return;
  }
  wakeStandstill(current, state, now);

  if (current.seek && !state.ready) {
    // It counts from when the video loaded.
    current.seek.at = now;
  } else if (current.seek && !wasReady) {
    current.seek.at = now;
    send("native_player_seek", { seconds: current.seek.target });
  } else if (current.seek) {
    const done = Math.abs(state.time - current.seek.target) < SEEK_DONE_SECONDS || now - current.seek.at > SEEK_GIVE_UP_MS;
    if (done) {
      current.seek = null;
      current.time = state.time;
      current.timeAt = now;
      current.commandAt = now;
      emit(current, "seeked");
      emit(current, "timeupdate");
    }
  } else {
    current.time = state.time;
    current.timeAt = now;
  }

  if (!wasReady && state.ready) {
    // Give AVPlayer a fresh settle window once the HLS item finishes loading and begins playback.
    current.commandAt = now;
    emit(current, "loadedmetadata");
    emit(current, "durationchange");
    emit(current, "loadeddata");
    emit(current, "canplay");
  }
  // AVPlayer often reports presentationSize one tick after ReadyToPlay (especially on HLS
  // livestreams). Emit `resize` whenever dimensions appear or change so `videoAspect` updates
  // for portrait fullscreen and adaptive sizing.
  if (state.width > 0 && state.height > 0 && (state.width !== prevWidth || state.height !== prevHeight)) {
    emit(current, "resize");
  }

  // Starts and stops that did not come from here (the floating window's own buttons, Control Center,
  // lock screen, or an interruption). Never treat a still-loading item (!state.ready) as paused, and
  // keep the player store aligned so the play/pause button never disagrees with AVPlayer.
  // While a seek is under way AVPlayer stands still without that being anyone's pause.
  if (!current.seek && now - current.commandAt > SETTLE_MS) {
    const syncPlayerStore = current.kind === "video";
    const store = syncPlayerStore ? usePlayerStore.getState() : null;
    const stopped = !state.playing && !state.waiting && state.ready && !state.ended;
    if (stopped && state.wanted && current.startedAt !== null && now - current.startedAt < START_AGAIN_MS) {
      current.startedAt = null;
      current.commandAt = now;
      send("native_player_play");
    } else if (stopped && (current.intent || Boolean(store?.isPlaying))) {
      current.intent = false;
      emit(current, "pause");
      if (syncPlayerStore && usePlayerStore.getState().isPlaying) usePlayerStore.getState().setIsPlaying(false);
    } else if (state.playing && (!current.intent || (syncPlayerStore && !store?.isPlaying))) {
      current.intent = true;
      // Update the store before dispatching `play` so Player.tsx's `pauseUnaskedStart` recognises
      // an intentional native resume (Control Center / Lock Screen / PiP) instead of pausing it.
      if (syncPlayerStore && store && !store.isPlaying) store.setIsPlaying(true);
      emit(current, "play");
    }
  }

  const waiting = state.waiting && current.intent;
  if (waiting && !current.announced.waiting) {
    current.announced.waiting = true;
    emit(current, "waiting");
  } else if (!waiting && current.announced.waiting) {
    current.announced.waiting = false;
    emit(current, "canplay");
  }
  if (state.playing && current.intent && !current.announced.playing) {
    current.announced.playing = true;
    emit(current, "playing");
  } else if (!state.playing) {
    current.announced.playing = false;
  }

  if (state.ended && !current.announced.ended) {
    current.announced.ended = true;
    current.intent = false;
    emit(current, "pause");
    emit(current, "ended");
  } else if (!state.ended) {
    current.announced.ended = false;
  }

  if (state.playing) emit(current, "timeupdate");
}

async function poll() {
  const current = facade;
  if (!current || current.polling) return;
  current.polling = true;
  const { swap } = current;
  const handedOver = swap?.handedOver;
  try {
    const state = await invoke<NativeState | null>("native_player_state");
    if (facade !== current) return;
    if (!state) {
      current.start.onGone();
      return;
    }
    adoptElements(current);
    // Asked before the new playlist was there, so it may tell of the old one.
    if (current.swap && (current.swap !== swap || !handedOver)) return;
    apply(current, state);
  } catch {
    // Try again on the next tick.
  } finally {
    current.polling = false;
  }
}

/** Starts standing in for the page's video (and silencing its audio element) for the native player. */
export function attachFacade(video: HTMLVideoElement, start: FacadeStart) {
  detachFacade();
  const now = performance.now();
  const realDuration = realGet<number>(video, "duration");
  const kind = start.kind ?? "video";
  const rootSelector = start.rootSelector ?? DEFAULT_ROOT_SELECTOR;
  const current: Facade = {
    kind,
    rootSelector,
    video,
    start,
    state: null,
    attachedAt: now,
    time: start.time,
    timeAt: now,
    fallbackDuration: Number.isFinite(realDuration) && realDuration > 0 ? realDuration : 0,
    intent: start.autoplay,
    commandAt: now,
    startedAt: start.autoplay ? now : null,
    seek: null,
    swap: null,
    progress: { time: start.time, bufferedEnd: 0, at: now },
    moved: { time: start.time, at: now },
    rate: start.rate,
    defaultRate: start.rate,
    videoVolume: realGet<number>(video, "volume"),
    videoMuted: realGet<boolean>(video, "muted"),
    audioVolume: start.volume,
    audioMuted: start.muted,
    announced: { waiting: false, playing: false, ended: false },
    polling: false,
    timer: 0,
    observer: null,
  };
  facade = current;
  if (kind === "video" && start.autoplay && !usePlayerStore.getState().isPlaying) {
    usePlayerStore.getState().setIsPlaying(true);
  }
  realPause(video);
  standInForVideo(current);
  adoptElements(current);
  const root = rootFor(rootSelector);
  if (root) {
    current.observer = new MutationObserver(() => adoptElements(current));
    current.observer.observe(root, { childList: true, subtree: true });
  }
  current.timer = window.setInterval(() => void poll(), POLL_MS);
  void poll();
}

/**
 * The native player is about to load another playlist of the same video (a quality or codec picked in
 * the menu): the page holds its place meanwhile. `onFailed` runs instead of the start's when the new
 * playlist can't be played or doesn't load in time. Call the result once the player has the playlist.
 */
export function expectSourceSwap(onFailed: (failure: PlaybackFailure) => void): () => void {
  const current = facade;
  if (!current) return () => {};
  current.time = currentTime(current);
  current.timeAt = performance.now();
  const swap: SourceSwap = { handedOver: false, onFailed };
  current.swap = swap;
  announceWaiting(current);
  return () => {
    const now = performance.now();
    current.attachedAt = now;
    current.progress = { time: -1, bufferedEnd: 0, at: now };
    swap.handedOver = true;
  };
}

/** Where the video is, in seconds, or null while the native player is closed. */
export function nativePlayerTime(): number | null {
  return facade ? currentTime(facade) : null;
}

/** Gives the elements back, and says where the video had got to, in seconds. */
export function detachFacade(): number {
  const current = facade;
  if (!current) return 0;
  facade = null;
  const time = currentTime(current);
  window.clearInterval(current.timer);
  current.observer?.disconnect();
  restore(current.video, VIDEO_PROPERTIES);
  for (const audio of silencedAudio) restore(audio, AUDIO_PROPERTIES);
  silencedAudio.clear();
  return time;
}
