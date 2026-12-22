import { getString } from "../i18n/index";
import { showDownloadNotification } from "../api/downloads";
import { profileStorage } from "../storage/profileStorage";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useUiStore } from "../../store/useUiStore";

/**
 * The daily limit: counts the time videos play (Shorts, Picture in Picture and background play too)
 * and, once it is used up, pauses them for the rest of the day, as on Flow for Android.
 */

const STORAGE_KEY = "flow_ios_daily_watch";
export const LIMIT_TICK_MS = 5_000;
/** The page can sleep between two ticks while the video plays on in the background; longer gaps are a closed app. */
const MAX_GAP_MS = 5 * 60_000;
const WARNING_MS = 5 * 60_000;

export interface DayUse {
  day: string;
  ms: number;
}

export const dayOf = (at: number): string => {
  const date = new Date(at);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
};

/** Today's time with `elapsed` more of play added; a new day starts from nothing. */
export function addUse(use: DayUse | null, now: number, elapsed: number): DayUse {
  const day = dayOf(now);
  const before = use?.day === day ? use.ms : 0;
  return { day, ms: before + Math.min(Math.max(elapsed, 0), MAX_GAP_MS) };
}

export type LimitStep = "ok" | "warn" | "reached";

/** What the time used means: the warning comes once, as the last five minutes begin. */
export function limitStep(before: number, after: number, limitMs: number): LimitStep {
  if (after >= limitMs) return "reached";
  const warnAt = limitMs - WARNING_MS;
  return warnAt > 0 && before < warnAt && after >= warnAt ? "warn" : "ok";
}

function readUse(): DayUse | null {
  try {
    const parsed = JSON.parse(profileStorage.getItem(STORAGE_KEY) ?? "null") as DayUse | null;
    return parsed && typeof parsed.day === "string" && Number.isFinite(parsed.ms) ? parsed : null;
  } catch {
    return null;
  }
}

function writeUse(use: DayUse) {
  try {
    profileStorage.setItem(STORAGE_KEY, JSON.stringify(use));
  } catch {
    // Without storage the time counts until Flow closes.
  }
}

const playingVideos = () => [...document.querySelectorAll("video")].filter((video) => !video.paused && !video.ended);

function pauseVideos() {
  for (const video of playingVideos()) video.pause();
  if (usePlayerStore.getState().isPlaying) usePlayerStore.getState().setIsPlaying(false);
}

function tell(title: "ios_daily_limit_warning_title" | "ios_daily_limit_reached_title", body: "ios_daily_limit_warning_body" | "ios_daily_limit_reached_body") {
  useUiStore.getState().showToast({ message: `${getString(title)}. ${getString(body)}`, durationMs: 8_000 });
  if (document.hidden) void showDownloadNotification(getString(title), getString(body)).catch(() => {});
}

/** Watches over the limit until the returned function is called. */
export function watchDailyLimit(limitMinutes: number): () => void {
  const limitMs = limitMinutes * 60_000;
  let last = Date.now();
  let use = readUse();
  let wasPlaying = false;
  const tick = () => {
    const now = Date.now();
    const playing = playingVideos().length > 0;
    const before = use?.day === dayOf(now) ? use.ms : 0;
    if (playing) {
      use = addUse(use, now, wasPlaying ? now - last : 0);
      writeUse(use);
      const step = limitStep(before, use.ms, limitMs);
      if (step === "warn") tell("ios_daily_limit_warning_title", "ios_daily_limit_warning_body");
      if (step === "reached") {
        pauseVideos();
        tell("ios_daily_limit_reached_title", "ios_daily_limit_reached_body");
      }
    }
    wasPlaying = playing;
    last = now;
  };
  const timer = window.setInterval(tick, LIMIT_TICK_MS);
  // Media events don't bubble, but a capturing listener hears a video start, so one started after the
  // limit stops at once instead of at the next tick.
  document.addEventListener("playing", tick, true);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("playing", tick, true);
  };
}
