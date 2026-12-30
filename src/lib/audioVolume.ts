import type { AudioTrack } from "../types/video";

/**
 * The copy of `track` in the asked volume: YouTube's stable-volume audio or the normal one. A
 * track that comes in one volume only is returned as it is.
 */
export function audioInVolume<T extends AudioTrack | null>(track: T, stable: boolean): T | AudioTrack {
  if (!track || Boolean(track.isStable) === stable) return track;
  return track.otherVolume ?? track;
}
