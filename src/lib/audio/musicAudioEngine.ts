import { loudnessFactor, MUSIC_MAX_CUT_DB } from "../loudness";
import { IS_LINUX_RUNTIME, IS_MACOS_RUNTIME, IS_MOBILE_RUNTIME } from "../platform";
import { createAudioContext, keepRunning, resumeWithin, webAudioSupported } from "./audioContext";
import { QUICK_FADE_IN_SECONDS } from "./crossfade";
import { fadeInGain, fadeOutGain, resetFade, scheduleFade, steppedFade, type CrossfadeCurve } from "./crossfadeRamp";
import { EQ_GRAPH_OFF, type EqGraphSpec } from "./eq/graphPlan";
import { EqChain, RAMP_TIME_CONSTANT } from "./eqChain";
import { pastListedEnd, playableLength } from "./listedLength";
import { volumeGain } from "./volumeCurve";
import { webAudioHears } from "./webAudioFormats";

/**
 * One of the two <audio> elements. While one plays, the other can hold the next
 * track already buffered, so the change at a track boundary is a swap rather
 * than a fresh load.
 */
interface Slot {
  el: HTMLAudioElement | null;
  source: MediaElementAudioSourceNode | null;
  normGain: GainNode | null;
  /** The crossfade's share of this element, on the audio clock. */
  fadeGain: GainNode | null;
  /** The same share when WebAudio is not in use, applied to the element's volume. */
  fade: number;
  loudnessDb: number | null;
  /** The loaded file's MIME type, which decides whether WebAudio can hear it. */
  mime: string | null;
  /** The song's listed length in seconds, for when the element reports a wrong one. */
  listed: number | null;
  /** Set once the end at the listed length has been handed to the player. */
  listedEndTaken: boolean;
  /** The track a standby slot holds, so a swap only ever plays the right one. */
  key: string | null;
}

const emptySlot = (): Slot => ({
  el: null,
  source: null,
  normGain: null,
  fadeGain: null,
  fade: 1,
  loudnessDb: null,
  mime: null,
  listed: null,
  listedEndTaken: false,
  key: null,
});

function unload(el: HTMLAudioElement): void {
  el.pause();
  el.removeAttribute("src");
  try {
    el.load();
  } catch {
  }
}

interface Fade {
  previous: Slot;
  done: ReturnType<typeof setTimeout>;
  cancelSteps: (() => void) | null;
}

/** A fade on one element alone: a song fading out with nothing ready to blend into, or the next one coming in after it. */
interface SoloFade {
  slot: Slot;
  cancelSteps: (() => void) | null;
  done: ReturnType<typeof setTimeout> | null;
}

/** The song a skip moved away from, playing on until the next one starts. */
interface HeldSkip {
  previous: Slot;
  seconds: number;
  giveUp: ReturnType<typeof setTimeout>;
}

/** A skip whose next song hasn't started by then lets the old one go. */
const SKIP_HOLD_LIMIT_MS = 10_000;

class MusicAudioEngine {
  private slots: [Slot, Slot] = [emptySlot(), emptySlot()];
  private activeIndex: 0 | 1 = 0;
  private ctx: AudioContext | null = null;
  private chain: EqChain | null = null;
  private volGain: GainNode | null = null;

  private graphReady = false;
  private webAudioFailed = false;
  private availabilityListeners = new Set<(available: boolean) => void>();

  private volume = 1;
  private muted = false;
  /** The sleep timer's fade-out, from 1 (none) down to 0. */
  private fadeLevel = 1;
  private normalizationEnabled = true;
  private eqSpec: EqGraphSpec = EQ_GRAPH_OFF;
  private eqEngaged = false;
  private speed = 1;
  private crossfadeEnabled = false;
  private crossfadeCurve: CrossfadeCurve = "EQUAL_POWER";
  private armedFadeSeconds: number | null = null;
  private fading: Fade | null = null;
  private solo: SoloFade | null = null;
  private held: HeldSkip | null = null;
  /** Set once a song faded out on its own: the next one to play comes in over `QUICK_FADE_IN_SECONDS`. */
  private quickFadeIn = false;
  /** Bumped by every load, so a fade-in waiting for one song never starts on a later one. */
  private loadToken = 0;
  private playToken = 0;
  private preloadAfterFade: (() => void) | null = null;
  private attachWaiters: Array<() => void> = [];
  private lastPlayBlocked = false;

  private get active(): Slot {
    return this.slots[this.activeIndex];
  }

  private get standby(): Slot {
    return this.slots[this.activeIndex === 0 ? 1 : 0];
  }

  // --- lifecycle ----------------------------------------------------------

  /** Bind the two hidden <audio> elements. Safe to call again on HMR. */
  attach(elements: [HTMLAudioElement, HTMLAudioElement]): void {
    if (this.slots[0].el === elements[0] && this.slots[1].el === elements[1]) return;
    this.slots = [emptySlot(), emptySlot()];
    this.activeIndex = 0;
    this.fading = null;
    this.solo = null;
    this.held = null;
    this.quickFadeIn = false;
    this.preloadAfterFade = null;
    for (const [i, el] of elements.entries()) {
      // Required for WebAudio to receive (non-silent) cross-origin samples.
      el.crossOrigin = "anonymous";
      el.preload = "auto";
      el.preservesPitch = true;
      this.slots[i as 0 | 1].el = el;
    }
    this.graphReady = false;
    this.applySpeed();
    this.engageWhilePlaying();
    this.applyGain();
    if (this.attachWaiters.length > 0) {
      const waiters = this.attachWaiters.splice(0);
      for (const resolve of waiters) resolve();
    }
  }

  /** Resolves true once `<audio>` elements are attached, or false if `timeoutMs` elapses first. */
  whenAttached(timeoutMs = 3_000): Promise<boolean> {
    if (this.active.el) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const index = this.attachWaiters.indexOf(onAttach);
        if (index >= 0) this.attachWaiters.splice(index, 1);
        resolve(false);
      }, timeoutMs);
      const onAttach = () => {
        clearTimeout(timer);
        resolve(true);
      };
      this.attachWaiters.push(onAttach);
    });
  }

  /** The element currently playing — the one whose events the player follows. */
  getActiveElement(): HTMLAudioElement | null {
    return this.active.el;
  }

  /**
   * Routes both elements through WebAudio. Done only once the equalizer changes the sound or
   * crossfade is on: a media element taken over by WebAudio can never play on its own again, and
   * loudness normalization only ever turns down, which the element's own volume does.
   */
  private ensureGraph(): void {
    if (this.graphReady || this.webAudioFailed || !this.slots[0].el || !this.slots[1].el) return;
    try {
      if (!this.ctx) {
        const ctx = createAudioContext();
        if (!ctx) throw new Error("No AudioContext");
        this.ctx = ctx;
        keepRunning(ctx, () => !!this.active.el && !this.active.el.paused);
      }
      const ctx = this.ctx;

      this.chain = new EqChain(ctx);
      this.volGain = ctx.createGain();
      this.chain.output.connect(this.volGain);
      this.volGain.connect(ctx.destination);

      // Each element keeps its own loudness and crossfade gains, since the two
      // hold different tracks; both feed the one shared EQ and volume chain.
      for (const slot of this.slots) {
        if (!slot.el) continue;
        slot.source = ctx.createMediaElementSource(slot.el);
        slot.normGain = ctx.createGain();
        slot.fadeGain = ctx.createGain();
        slot.fadeGain.gain.value = slot.fade;
        slot.source.connect(slot.normGain);
        slot.normGain.connect(slot.fadeGain);
        slot.fadeGain.connect(this.chain.input);
      }

      this.graphReady = true;
      this.applyGain();
      this.chain.apply(this.eqSpec);
      // Turned on mid-song: the context has to run for the element to be heard.
      if (this.active.el && !this.active.el.paused) void resumeWithin(ctx);
    } catch (err) {
      console.warn("[musicAudioEngine] WebAudio graph unavailable, playing without the equalizer", err);
      this.webAudioFailed = true;
      this.notifyAvailability();
      this.applyGain();
    }
  }

  // --- transport ----------------------------------------------------------

  async load(url: string, mime: string | null, listedSeconds: number | null = null): Promise<void> {
    const el = this.active.el;
    if (!el) return;
    this.loadToken += 1;
    this.prepareEntrance(this.active);
    this.active.key = null;
    this.active.mime = mime;
    this.active.listed = listedSeconds;
    this.active.listedEndTaken = false;
    this.applyGain();
    el.src = url;
    try {
      el.load();
    } catch {
    }
  }

  /**
   * Start buffering `url` on the standby element for the track `key`, so it can
   * take over the moment the current track ends. A no-op when it already holds
   * that track. While it is still fading out the last one, this waits for that fade to run its course.
   */
  preload(
    key: string,
    url: string,
    loudnessDb: number | null,
    mime: string | null,
    listedSeconds: number | null = null,
  ): void {
    if (this.fading || this.held) {
      this.preloadAfterFade = () => this.preload(key, url, loudnessDb, mime, listedSeconds);
      return;
    }
    const slot = this.standby;
    if (!slot.el || slot.key === key) return;
    slot.key = key;
    slot.loudnessDb = loudnessDb;
    slot.mime = mime;
    slot.listed = listedSeconds;
    slot.listedEndTaken = false;
    slot.el.src = url;
    try {
      slot.el.load();
    } catch {
    }
    this.applyGain();
  }

  /** Whether the standby element holds `key` (buffered or still buffering). */
  hasPreloaded(key: string): boolean {
    return this.standby.key === key && !!this.standby.el?.getAttribute("src");
  }

  /**
   * Whether the standby element holds `key` with audio it can play right now.
   * One whose fetch failed or never delivered anything would stall forever if
   * swapped in, so it is skipped and the track loads the normal way.
   */
  canPlayPreloaded(key: string): boolean {
    const el = this.standby.el;
    return (
      this.hasPreloaded(key) &&
      !!el &&
      !el.error &&
      el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
    );
  }

  /** Makes the next `activatePreloaded` a crossfade of `seconds` instead of a cut. */
  armCrossfade(seconds: number): void {
    this.armedFadeSeconds = seconds > 0 ? seconds : null;
  }

  /**
   * Makes the next `load` play on the other element while the song now playing carries on, and
   * fades the two over `seconds` once the new one plays, as Android's skip does: the old song
   * never goes quiet while the next one resolves and buffers. A second skip before then only
   * changes what loads.
   */
  holdForSkip(seconds: number): void {
    if (this.held) return;
    this.finishFade();
    this.quickFadeIn = false;
    this.endSolo();
    const previous = this.active;
    if (seconds <= 0 || !previous.el || previous.el.paused) return;
    this.activeIndex = this.activeIndex === 0 ? 1 : 0;
    const next = this.active;
    this.release(next);
    this.silence(next);
    const el = next.el;
    const token = this.loadToken + 1;
    el?.addEventListener("playing", () => {
      if (this.loadToken >= token) this.startHeldFade();
    }, { once: true });
    this.held = { previous, seconds, giveUp: setTimeout(() => this.dropHeld(), SKIP_HOLD_LIMIT_MS) };
    this.applyGain();
  }

  private startHeldFade(): void {
    const held = this.held;
    if (!held) return;
    clearTimeout(held.giveUp);
    this.held = null;
    if (!held.previous.el || held.previous.el.paused) {
      this.release(held.previous);
      this.restore(this.active);
      return;
    }
    this.startFade(held.previous, held.seconds);
  }

  /** Lets the song a skip held go at once: the next one didn't start, or playback stopped. */
  private dropHeld(): void {
    const held = this.held;
    if (!held) return;
    clearTimeout(held.giveUp);
    this.held = null;
    this.release(held.previous);
    this.restore(this.active);
    const preload = this.preloadAfterFade;
    this.preloadAfterFade = null;
    preload?.();
  }

  /**
   * Fades the song out on its own over `seconds` when no next song is ready to blend with, as
   * Android does rather than dropping the fade; the next song to play then comes in over
   * `QUICK_FADE_IN_SECONDS`. A seek or a pause puts the song back to full volume.
   */
  fadeThrough(seconds: number): void {
    if (this.solo || this.fading || this.held || seconds <= 0 || !this.active.el) return;
    this.soloFade(this.active, "out", seconds);
    this.quickFadeIn = true;
  }

  /** Whether the song is fading out on its own, so it isn't started again on every tick. */
  isFadingThrough(): boolean {
    return !!this.solo && !this.solo.done;
  }

  /** Repeat one after a song faded out on its own: back to the start, coming in quickly. */
  replay(): void {
    const quick = this.quickFadeIn;
    this.seek(0);
    if (quick) {
      this.loadToken += 1;
      this.quickFadeIn = true;
      this.prepareEntrance(this.active);
    }
  }

  /** A song loading after one that faded out on its own starts silent and comes in quickly; any other starts at full. */
  private prepareEntrance(slot: Slot): void {
    const quick = this.quickFadeIn;
    this.quickFadeIn = false;
    // A song that faded out on another element is emptied by the caller, so it isn't turned back up here.
    const solo = this.solo;
    this.solo = null;
    solo?.cancelSteps?.();
    if (solo?.done) clearTimeout(solo.done);
    if (!quick) {
      // A song a skip loads stays silent until the fade brings it in.
      if (slot.fade !== 1 && !this.held) this.restore(slot);
      return;
    }
    this.silence(slot);
    const el = slot.el;
    const token = this.loadToken;
    const begin = () => {
      if (this.loadToken === token && this.active === slot) this.soloFade(slot, "in", QUICK_FADE_IN_SECONDS);
    };
    if (el && !el.paused && el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) begin();
    else el?.addEventListener("playing", begin, { once: true });
  }

  private soloFade(slot: Slot, direction: "in" | "out", seconds: number): void {
    this.endSolo();
    let cancelSteps: (() => void) | null = null;
    if (this.ctx && this.routes(slot) && slot.fadeGain) {
      scheduleFade(slot.fadeGain.gain, direction, this.ctx.currentTime, seconds, this.crossfadeCurve);
    } else {
      const gain = direction === "in" ? fadeInGain : fadeOutGain;
      cancelSteps = steppedFade(seconds, (progress) => {
        slot.fade = gain(progress, this.crossfadeCurve);
        this.applyGain();
      });
    }
    // A fade out holds until the song ends or loads another; a fade in hands back full volume.
    const done = direction === "in" ? setTimeout(() => this.endSolo(), seconds * 1_000 + 50) : null;
    this.solo = { slot, cancelSteps, done };
  }

  /** Puts the element a solo fade moved back at full volume. */
  private endSolo(): void {
    const solo = this.solo;
    if (!solo) return;
    this.solo = null;
    solo.cancelSteps?.();
    if (solo.done) clearTimeout(solo.done);
    this.restore(solo.slot);
  }

  private silence(slot: Slot): void {
    slot.fade = 0;
    if (this.ctx && slot.fadeGain) {
      slot.fadeGain.gain.cancelScheduledValues(this.ctx.currentTime);
      slot.fadeGain.gain.setValueAtTime(0, this.ctx.currentTime);
    }
    this.applyGain();
  }

  private restore(slot: Slot): void {
    slot.fade = 1;
    if (this.ctx && slot.fadeGain) resetFade(slot.fadeGain.gain, this.ctx.currentTime);
    this.applyGain();
  }

  /**
   * Make the standby element the active one when it holds `key`. The caller
   * then plays it; the element that was playing is emptied, at once or at the
   * end of an armed crossfade.
   */
  activatePreloaded(key: string): boolean {
    const fadeSeconds = this.armedFadeSeconds;
    this.armedFadeSeconds = null;
    if (!this.canPlayPreloaded(key)) return false;
    this.finishFade();
    const previous = this.active;
    this.activeIndex = this.activeIndex === 0 ? 1 : 0;
    this.loadToken += 1;
    this.prepareEntrance(this.active);
    this.active.key = null;
    if (fadeSeconds !== null && previous.el && !previous.el.paused) {
      this.startFade(previous, fadeSeconds);
    } else {
      this.release(previous);
    }
    this.applyGain();
    return true;
  }

  private release(slot: Slot): void {
    if (slot.el) unload(slot.el);
    if (slot.fade !== 1) this.restore(slot);
    slot.key = null;
    slot.loudnessDb = null;
    slot.mime = null;
    slot.listed = null;
    slot.listedEndTaken = false;
  }

  // The two elements play together while their gains move in opposite directions; the one
  // fading out is emptied when the fade ends.
  private startFade(previous: Slot, seconds: number): void {
    const next = this.active;
    let cancelSteps: (() => void) | null = null;
    if (this.ctx && this.routes(previous) && this.routes(next) && previous.fadeGain && next.fadeGain) {
      const t = this.ctx.currentTime;
      scheduleFade(previous.fadeGain.gain, "out", t, seconds, this.crossfadeCurve);
      scheduleFade(next.fadeGain.gain, "in", t, seconds, this.crossfadeCurve);
    } else {
      cancelSteps = steppedFade(seconds, (progress) => {
        previous.fade = fadeOutGain(progress, this.crossfadeCurve);
        next.fade = fadeInGain(progress, this.crossfadeCurve);
        this.applyGain();
      });
    }
    const done = setTimeout(() => {
      const preload = this.preloadAfterFade;
      this.finishFade();
      preload?.();
    }, seconds * 1_000 + 50);
    this.fading = { previous, done, cancelSteps };
  }

  /** Ends a crossfade now: the outgoing element is emptied and both gains return to full. */
  private finishFade(): void {
    const fading = this.fading;
    if (!fading) return;
    this.fading = null;
    this.preloadAfterFade = null;
    clearTimeout(fading.done);
    fading.cancelSteps?.();
    this.release(fading.previous);
    for (const slot of this.slots) {
      slot.fade = 1;
      if (this.ctx && slot.fadeGain) resetFade(slot.fadeGain.gain, this.ctx.currentTime);
    }
    this.applyGain();
    // A speed change made during the fade was held back on Linux; apply it now.
    this.applySpeed();
  }

  /** Drop whatever the standby element holds, returning the track it was. */
  clearPreload(): string | null {
    this.finishFade();
    const slot = this.standby;
    if (this.held?.previous === slot) return null;
    const key = slot.key;
    if (key === null) return null;
    this.release(slot);
    return key;
  }

  /** Loudness of the track now playing, as recorded when it was loaded. */
  getActiveLoudness(): number | null {
    return this.active.loudnessDb;
  }

  /**
   * Seek once the element knows its duration. Setting `currentTime` on an
   * element still fetching metadata is ignored by WebKit.
   */
  seekWhenReady(seconds: number): void {
    const el = this.active.el;
    if (!el || !Number.isFinite(seconds) || seconds <= 0) return;
    if (el.readyState >= HTMLMediaElement.HAVE_METADATA) {
      el.currentTime = seconds;
      return;
    }
    el.addEventListener("loadedmetadata", () => {
      if (this.active.el === el) el.currentTime = seconds;
    }, { once: true });
  }

  /** Whether the most recent `play()` call was rejected by the WebView (e.g. background autoplay). */
  wasLastPlayBlocked(): boolean {
    return this.lastPlayBlocked;
  }

  /** Delay before retrying a transient background `el.play()` rejection on mobile. */
  private static readonly MOBILE_PLAY_RETRY_MS = 250;

  async play(): Promise<void> {
    const el = this.active.el;
    if (!el) {
      this.lastPlayBlocked = false;
      return;
    }
    const token = this.loadToken;
    const playId = ++this.playToken;
    const isStale = () =>
      this.playToken !== playId || this.active.el !== el || this.loadToken !== token;
    if (this.needsGraph()) this.ensureGraph();
    if (this.ctx) await resumeWithin(this.ctx);
    if (isStale()) return;
    try {
      await el.play();
      if (isStale()) {
        // Paused, stopped, or replaced while `el.play()` was still pending: keep it paused.
        el.pause();
        return;
      }
      this.lastPlayBlocked = false;
      return;
    } catch (err) {
      if (isStale()) return;
      // On iOS background track transitions or immediately after an AVAudioSession interruption,
      // WebKit can transiently reject the first play() call before the audio route finishes
      // reactivating. Retry once briefly before marking playback blocked.
      if (IS_MOBILE_RUNTIME) {
        await new Promise((resolve) => setTimeout(resolve, MusicAudioEngine.MOBILE_PLAY_RETRY_MS));
        if (!isStale()) {
          if (this.ctx) await resumeWithin(this.ctx);
          if (isStale()) return;
          try {
            await el.play();
            if (isStale()) {
              el.pause();
              return;
            }
            this.lastPlayBlocked = false;
            return;
          } catch (retryErr) {
            if (isStale()) return;
            console.warn("[musicAudioEngine] play() retry rejected", retryErr);
          }
        } else {
          return;
        }
      }
      this.lastPlayBlocked = true;
      console.warn("[musicAudioEngine] play() rejected", err);
    }
  }

  /** The audio context's state, for start-up diagnostics. */
  getContextState(): AudioContextState | "none" {
    return this.ctx?.state ?? "none";
  }

  pause(): void {
    this.playToken += 1;
    this.lastPlayBlocked = false;
    this.finishFade();
    this.dropHeld();
    this.quickFadeIn = false;
    this.endSolo();
    this.active.el?.pause();
  }

  stop(): void {
    this.playToken += 1;
    this.lastPlayBlocked = false;
    this.finishFade();
    this.dropHeld();
    this.quickFadeIn = false;
    this.endSolo();
    for (const slot of this.slots) this.release(slot);
  }

  seek(seconds: number): void {
    if (this.solo && !this.solo.done) {
      this.quickFadeIn = false;
      this.endSolo();
    }
    const el = this.active.el;
    if (el && Number.isFinite(seconds)) {
      el.currentTime = Math.max(0, seconds);
      this.active.listedEndTaken = false;
    }
  }

  getCurrentTime(): number {
    return this.active.el?.currentTime ?? 0;
  }

  /** Seconds buffered ahead on the playing element, for stall detection. */
  getBufferedEnd(): number {
    const el = this.active.el;
    if (!el || el.buffered.length === 0) return 0;
    return el.buffered.end(el.buffered.length - 1);
  }

  /** The playing element's `MediaError` code, or null while it has none. */
  getErrorCode(): number | null {
    return this.active.el?.error?.code ?? null;
  }

  /** The reason the playing element's engine gave for its error, such as WebKitGTK's GStreamer message. */
  getErrorMessage(): string | null {
    return this.active.el?.error?.message || null;
  }

  getDuration(): number {
    return playableLength(this.active.el?.duration ?? Number.NaN, this.active.listed);
  }

  /**
   * True once, when the playing song passes its listed length on an element that reports more
   * than it holds. The element would play silence until its own end and fire `ended` only then,
   * so it is paused here and the caller ends the song instead.
   */
  takeListedEnd(): boolean {
    const slot = this.active;
    const el = slot.el;
    if (!el || slot.listedEndTaken || !pastListedEnd(el.currentTime, el.duration, slot.listed)) return false;
    slot.listedEndTaken = true;
    el.pause();
    return true;
  }

  // --- speed --------------------------------------------------------------

  getSpeed(): number {
    return this.speed;
  }

  setSpeed(rate: number): void {
    this.speed = Math.max(0.5, Math.min(2, rate));
    this.applySpeed();
  }

  /**
   * WebKitGTK flushes its GStreamer pipeline on every `playbackRate` write, so the rate is only
   * written when it differs, and on Linux not while two elements are crossfading. The default
   * rate carries it across loads, which reset `playbackRate` to it.
   */
  private applySpeed(): void {
    if (IS_LINUX_RUNTIME && this.fading) return;
    for (const slot of this.slots) {
      const el = slot.el;
      if (!el) continue;
      if (el.defaultPlaybackRate !== this.speed) el.defaultPlaybackRate = this.speed;
      if (el.playbackRate !== this.speed) el.playbackRate = this.speed;
    }
  }

  // --- gain (volume + loudness normalization) -----------------------------

  /** `volume` is the slider position; it plays on a perceptual curve. */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  /** Loudness of the track now playing, and whether to normalize to it. */
  setLoudness(loudnessDb: number | null, enabled: boolean): void {
    this.active.loudnessDb = loudnessDb;
    this.normalizationEnabled = enabled;
    this.applyGain();
  }

  private normalizationFactor(loudnessDb: number | null): number {
    return loudnessFactor(loudnessDb, this.normalizationEnabled, MUSIC_MAX_CUT_DB);
  }

  /**
   * Fades the music to silence by the time `remainingSeconds` have passed,
   * from `level` now. With WebAudio the ramp runs on the audio clock, so it
   * keeps going while timers are throttled in a hidden window; without it the
   * element's volume steps down each time this is called again.
   */
  fadeOut(level: number, remainingSeconds: number): void {
    this.fadeLevel = Math.max(0, Math.min(1, level));
    if (this.graphReady && this.ctx && this.volGain) {
      const gain = this.volGain.gain;
      const t = this.ctx.currentTime;
      gain.cancelScheduledValues(t);
      gain.setValueAtTime((this.muted ? 0 : volumeGain(this.volume)) * this.fadeLevel, t);
      gain.linearRampToValueAtTime(0, t + Math.max(0, remainingSeconds));
      return;
    }
    this.applyGain();
  }

  /** Back to full volume after a fade-out stopped or was cancelled. */
  resetFade(): void {
    if (this.fadeLevel === 1) return;
    this.fadeLevel = 1;
    if (this.graphReady && this.ctx && this.volGain) this.volGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.applyGain();
  }

  private applyGain(): void {
    const vol = (this.muted ? 0 : volumeGain(this.volume)) * this.fadeLevel;

    const t = this.ctx?.currentTime ?? 0;
    if (this.graphReady && this.volGain) this.volGain.gain.setTargetAtTime(vol, t, RAMP_TIME_CONSTANT);
    // A scheduled crossfade owns the fade gains until it ends; a stepped one moves `slot.fade`.
    const scheduledFade = !!this.fading && !this.fading.cancelSteps;
    const scheduledSolo = this.solo && !this.solo.cancelSteps ? this.solo.slot : null;
    for (const slot of this.slots) {
      if (!slot.el) continue;
      const norm = this.normalizationFactor(slot.loudnessDb);
      if (this.routes(slot)) {
        slot.normGain?.gain.setTargetAtTime(norm, t, RAMP_TIME_CONSTANT);
        if (!scheduledFade && slot !== scheduledSolo) slot.fadeGain?.gain.setTargetAtTime(slot.fade, t, RAMP_TIME_CONSTANT);
        slot.el.volume = 1;
        slot.el.muted = false;
      } else {
        slot.el.volume = Math.max(0, Math.min(1, vol * norm * slot.fade));
        slot.el.muted = this.muted;
      }
    }
  }

  /** Whether `slot` plays through the graph, rather than past it on its own volume. */
  private routes(slot: Slot): boolean {
    return this.graphReady && !!slot.source && webAudioHears(slot.mime);
  }

  // --- crossfade ----------------------------------------------------------

  setCrossfadeCurve(curve: CrossfadeCurve): void {
    this.crossfadeCurve = curve;
  }

  /** Crossfades are timed on the audio clock, so turning them on brings WebAudio in. */
  setCrossfadeEnabled(enabled: boolean): void {
    this.crossfadeEnabled = enabled;
    this.engageWhilePlaying();
  }

  // --- equalizer ----------------------------------------------------------

  /**
   * The curve to run, and whether it changes the sound. The graph is built the first time it
   * does; after that every change, including switching off, only glides the filters.
   */
  setEq(spec: EqGraphSpec, engaged: boolean): void {
    this.eqSpec = spec;
    this.eqEngaged = engaged;
    this.engageWhilePlaying();
    this.chain?.apply(spec);
  }

  private needsGraph(): boolean {
    return this.eqEngaged || this.crossfadeEnabled;
  }

  /**
   * Builds the graph now when music is playing (a change the user just made), otherwise on the
   * next play: a context made at startup, outside any click, may never be allowed to run.
   */
  private engageWhilePlaying(): void {
    if (this.needsGraph() && this.active.el && !this.active.el.paused) this.ensureGraph();
  }

  /**
   * Whether streams should come as AAC: on Apple WebKit (macOS and iOS) only MP4/AAC audio uses
   * the native hardware pipeline and reaches the WebAudio graph reliably in the background.
   */
  wantsAac(): boolean {
    return Boolean(IS_MACOS_RUNTIME || IS_MOBILE_RUNTIME);
  }

  /** False once WebAudio failed here, so the equalizer cannot be heard. */
  isEqAvailable(): boolean {
    return !this.webAudioFailed && webAudioSupported();
  }

  onEqAvailabilityChange(listener: (available: boolean) => void): () => void {
    this.availabilityListeners.add(listener);
    return () => this.availabilityListeners.delete(listener);
  }

  private notifyAvailability(): void {
    for (const listener of this.availabilityListeners) listener(this.isEqAvailable());
  }
}

// Module singleton — survives route changes (lives outside the React tree).
export const musicAudioEngine = new MusicAudioEngine();
