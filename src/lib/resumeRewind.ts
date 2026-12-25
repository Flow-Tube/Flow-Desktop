import { invoke } from "@tauri-apps/api/core";

import { seekToTime } from "./playerSeek";
import { SETTINGS } from "./settings/schema";
import { getSettingValue, useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";

export interface RewindSettings {
  /** How far a video jumps back when it plays again; 0 leaves it where it was. */
  seconds: number;
  /** Only after a pause this long. */
  minPauseSeconds: number;
}

/** Where a video picks up after a pause, a little earlier so its context is back; null to go on where it stopped. */
export function resumeTarget(position: number, pausedForSeconds: number, { seconds, minPauseSeconds }: RewindSettings): number | null {
  if (seconds <= 0 || pausedForSeconds < minPauseSeconds) return null;
  return Math.max(0, position - seconds);
}

const readSettings = (): RewindSettings => ({
  seconds: Number(getSettingValue(SETTINGS.RESUME_REWIND_SECONDS)) || 0,
  minPauseSeconds: Number(getSettingValue(SETTINGS.RESUME_REWIND_MIN_PAUSE)) || 0,
});

/** Rewinds the video player on resume, and tells the native player of what is only listened to how to do it. */
export function watchResumeRewind(): () => void {
  let paused: { videoId: string; at: number; position: number } | null = null;
  const unsubPlayer = usePlayerStore.subscribe((state, prev) => {
    if (state.isPlaying === prev.isPlaying) return;
    const video = state.currentVideo;
    if (!state.isPlaying) {
      const started = video && !video.isLive && state.playbackStartedVideoId === video.id;
      paused = started ? { videoId: video.id, at: Date.now(), position: state.currentTime } : null;
      return;
    }
    const pause = paused;
    paused = null;
    // Sought while paused: that is where the person wants to go on.
    if (!pause || pause.videoId !== video?.id || Math.abs(state.currentTime - pause.position) > 1) return;
    if (state.duration > 0 && state.currentTime >= state.duration - 1) return;
    const target = resumeTarget(state.currentTime, (Date.now() - pause.at) / 1000, readSettings());
    if (target !== null) seekToTime(target);
  });

  let sent = "";
  const send = () => {
    const settings = readSettings();
    const key = `${settings.seconds}/${settings.minPauseSeconds}`;
    if (key === sent) return;
    sent = key;
    void invoke("ios_carplay_audio_only_set_resume_rewind", { ...settings }).catch(() => {});
  };
  send();
  const unsubSettings = useAppSettingsStore.subscribe(send);
  return () => {
    unsubPlayer();
    unsubSettings();
  };
}
