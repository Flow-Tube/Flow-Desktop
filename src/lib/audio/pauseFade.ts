import { SETTINGS } from "../settings/schema";
import { getSettingValue, useAppSettingsStore } from "../../store/useAppSettingsStore";
import { musicAudioEngine } from "./musicAudioEngine";

const FADE_SECONDS = 0.4;
/** Silence before the real pause, so the end of the fade is heard and not cut off. */
const HOLD_MS = 60;
/** The volume comes back only once the music has stopped, so the stop itself stays silent. */
const RESTORE_MS = 150;

let pausing: number | undefined;

const isOn = () => getSettingValue(SETTINGS.MUSIC_FADE_ON_PAUSE) === "true";

/** Pauses the music, fading it out first where that is wanted and possible. */
export function pauseMusic(): void {
  window.clearTimeout(pausing);
  if (!isOn() || !musicAudioEngine.canFade()) {
    musicAudioEngine.pause();
    return;
  }
  musicAudioEngine.fadeOut(1, FADE_SECONDS);
  pausing = window.setTimeout(() => {
    pausing = undefined;
    musicAudioEngine.pause();
    window.setTimeout(() => musicAudioEngine.resetFade(), RESTORE_MS);
  }, FADE_SECONDS * 1000 + HOLD_MS);
}

/** Plays on, rising from silence. Play pressed during the fade out turns it back. */
export function playMusic(): void {
  if (pausing !== undefined) {
    window.clearTimeout(pausing);
    pausing = undefined;
    musicAudioEngine.resetFade();
    return;
  }
  void (isOn() ? musicAudioEngine.playFadingIn(FADE_SECONDS) : musicAudioEngine.play());
}

/** Tells the engine whether it has to be able to fade. */
export function watchPauseFade(): () => void {
  let on: boolean | null = null;
  const apply = () => {
    if (on === isOn()) return;
    on = isOn();
    musicAudioEngine.setFadesOnPause(on);
  };
  apply();
  return useAppSettingsStore.subscribe(apply);
}
