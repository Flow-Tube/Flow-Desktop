/**
 * The audio language/track chosen for a video (manually or from its default/preferred track), for
 * the native iOS AVPlayer (`nativePlayer.ts`). Switching tracks notifies the active native player
 * immediately via `native_player_select_audio_track`, and opening a new native player picks up the
 * remembered choice for that video ID without being overwritten by preloaded neighbouring Shorts.
 */
export type NativeAudioChoice = {
  videoId: string;
  languageCode: string | null;
  label: string | null;
};

const MAX_REMEMBERED_CHOICES = 32;
const choices = new Map<string, NativeAudioChoice>();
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
  const existing = choices.get(videoId);
  if (
    existing &&
    existing.languageCode === next.languageCode &&
    existing.label === next.label
  ) {
    return;
  }
  choices.delete(videoId);
  choices.set(videoId, next);
  if (choices.size > MAX_REMEMBERED_CHOICES) {
    const oldest = choices.keys().next().value;
    if (oldest !== undefined) choices.delete(oldest);
  }
  for (const listener of listeners) listener(next);
}

export function nativeAudioChoice(videoId: string): NativeAudioChoice | null {
  return choices.get(videoId) ?? null;
}

export function onNativeAudioChoice(listener: (choice: NativeAudioChoice) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
