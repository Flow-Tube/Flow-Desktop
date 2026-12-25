import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { afterSongGap, cancelSongGap, pauseSongGap, resumeSongGap, silentWav } from "./songGap";
import { SETTINGS } from "../settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";

class FakeAudio {
  static last: FakeAudio;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  pause = vi.fn();
  play = vi.fn(() => Promise.resolve());
  constructor() {
    FakeAudio.last = this;
  }
}

const gapOf = (seconds: number) =>
  useAppSettingsStore.setState((state) => ({ values: { ...state.values, [SETTINGS.MUSIC_SONG_GAP_SECONDS]: String(seconds) } }));

describe("the pause between songs", () => {
  beforeEach(() => {
    vi.stubGlobal("Audio", FakeAudio);
    URL.createObjectURL = vi.fn(() => "blob:silence");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    cancelSongGap();
    vi.unstubAllGlobals();
  });

  it("starts the next song at once when there is none", () => {
    gapOf(0);
    const next = vi.fn();
    afterSongGap(next);
    expect(next).toHaveBeenCalledOnce();
    expect(pauseSongGap()).toBe(false);
  });

  it("waits for the silence, which pause and play hold and go on with", () => {
    gapOf(3);
    const next = vi.fn();
    afterSongGap(next);
    expect(next).not.toHaveBeenCalled();
    expect(pauseSongGap()).toBe(true);
    expect(resumeSongGap()).toBe(true);
    FakeAudio.last.onended?.();
    expect(next).toHaveBeenCalledOnce();
    expect(resumeSongGap()).toBe(false);
  });

  it("starts nothing once another song was picked", () => {
    gapOf(3);
    const next = vi.fn();
    afterSongGap(next);
    const { onended } = FakeAudio.last;
    cancelSongGap();
    onended?.();
    expect(next).not.toHaveBeenCalled();
  });

  it("is as long as it says and holds no sound", () => {
    const wav = new Uint8Array(silentWav(2));
    expect(wav.length).toBe(44 + 16_000);
    expect(wav.slice(44).every((sample) => sample === 128)).toBe(true);
  });
});
