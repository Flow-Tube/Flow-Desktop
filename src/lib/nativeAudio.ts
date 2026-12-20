/**
 * The audio language/track the viewer picked in the player's menu, for the native iOS AVPlayer
 * (`nativePlayer.ts`). Switching tracks notifies the active native player immediately via
 * `native_player_select_audio_track`, and opening a new native player picks up the remembered choice.
 */
export type NativeAudioChoice = {
  videoId: string;
  languageCode: string | null;
  label: string | null;
};

let choice: NativeAudioChoice | null = null;
const listeners = new Set<(choice: NativeAudioChoice) => void>();

export function chooseNativeAudioTrack(
  videoId: string,
  track: { languageCode?: string | null; label?: string | null } | null,
) {
  const next: NativeAudioChoice = {
    videoId,
    languageCode: track?.languageCode?.trim() || null,
    label: track?.label?.trim() || null,
  };
  if (
    choice &&
    choice.videoId === next.videoId &&
    choice.languageCode === next.languageCode &&
    choice.label === next.label
  ) {
    return;
  }
  choice = next;
  for (const listener of listeners) listener(choice);
}

export function nativeAudioChoice(videoId: string): NativeAudioChoice | null {
  return choice?.videoId === videoId ? choice : null;
}

export function onNativeAudioChoice(listener: (choice: NativeAudioChoice) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
