import { describe, expect, it, vi } from "vitest";
import { chooseNativeAudioTrack, nativeAudioChoice, onNativeAudioChoice } from "./nativeAudio";

describe("nativeAudio", () => {
  it("remembers the chosen audio track per video and notifies listeners", () => {
    const listener = vi.fn();
    const unsub = onNativeAudioChoice(listener);
    chooseNativeAudioTrack("vid1", { languageCode: "de", label: "German" });
    expect(nativeAudioChoice("vid1")).toEqual({ videoId: "vid1", languageCode: "de", label: "German" });
    expect(nativeAudioChoice("vid2")).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);

    // Repeating the same choice is a no-op.
    chooseNativeAudioTrack("vid1", { languageCode: "de", label: "German" });
    expect(listener).toHaveBeenCalledTimes(1);

    // Switching languages notifies listeners again.
    chooseNativeAudioTrack("vid1", { languageCode: "en", label: "English (original)" });
    expect(nativeAudioChoice("vid1")).toEqual({
      videoId: "vid1",
      languageCode: "en",
      label: "English (original)",
    });
    expect(listener).toHaveBeenCalledTimes(2);

    // Preloading another video does not overwrite the active video's remembered choice.
    chooseNativeAudioTrack("vid2", { languageCode: "de-DE", label: "German (DE)" });
    expect(nativeAudioChoice("vid1")).toEqual({
      videoId: "vid1",
      languageCode: "en",
      label: "English (original)",
    });
    expect(nativeAudioChoice("vid2")).toEqual({
      videoId: "vid2",
      languageCode: "de-DE",
      label: "German (DE)",
    });
    unsub();
  });
});
