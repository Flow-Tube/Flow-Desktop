import { SETTINGS } from "../settings/schema";
import { getSettingValue } from "../../store/useAppSettingsStore";

const SAMPLE_RATE = 8000;
const HEADER_BYTES = 44;

let gap: { element: HTMLAudioElement; url: string } | null = null;

/** Silence as a WAV file: 8 kHz, 8 bit, mono, where 128 is no sound. */
export function silentWav(seconds: number): ArrayBuffer {
  const samples = Math.round(SAMPLE_RATE * seconds);
  const buffer = new ArrayBuffer(HEADER_BYTES + samples);
  const view = new DataView(buffer);
  const text = (at: number, value: string) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  new Uint8Array(buffer, HEADER_BYTES).fill(128);
  return buffer;
}

export function cancelSongGap(): void {
  if (!gap) return;
  const { element, url } = gap;
  gap = null;
  element.onended = null;
  element.onerror = null;
  element.pause();
  URL.revokeObjectURL(url);
}

/**
 * Runs `next` after the pause between songs that was set, or at once. The pause is a silent song: with
 * nothing playing, iOS would put the app to sleep behind a locked screen and the next song never came.
 */
export function afterSongGap(next: () => void): void {
  cancelSongGap();
  const seconds = Number(getSettingValue(SETTINGS.MUSIC_SONG_GAP_SECONDS)) || 0;
  if (seconds <= 0) return next();
  const url = URL.createObjectURL(new Blob([silentWav(seconds)], { type: "audio/wav" }));
  const element = new Audio(url);
  gap = { element, url };
  const finish = () => {
    if (gap?.element !== element) return;
    cancelSongGap();
    next();
  };
  element.onended = finish;
  element.onerror = finish;
  void element.play().catch(finish);
}

/** Pause and play pressed between two songs hold and go on with the pause; true when there was one. */
export function pauseSongGap(): boolean {
  if (!gap) return false;
  gap.element.pause();
  return true;
}

export function resumeSongGap(): boolean {
  if (!gap) return false;
  void gap.element.play().catch(() => {});
  return true;
}
