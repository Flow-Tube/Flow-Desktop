export const OPEN_AUDIO_ONLY_CARD_EVENT = "flow:open-audio-only-card";

export interface NowPlayingSnapshot {
  audioOnly: { videoId: string | null; isPlaying: boolean };
  music: { trackId: string | null; isPlaying: boolean };
  short: { id: string | null; isPlaying: boolean };
  video: { id: string | null; isPlaying: boolean };
}

export type NowPlayingTarget =
  | { kind: "audio-only" }
  | { kind: "music" }
  | { kind: "short"; id: string }
  | { kind: "video"; id: string }
  | null;

/**
 * Picks which full player should open when the user taps the iOS Now Playing widget.
 * Prefers whichever surface is actively playing, falling back to the most relevant paused session.
 */
export function resolveNowPlayingTarget(snapshot: NowPlayingSnapshot): NowPlayingTarget {
  if (snapshot.audioOnly.videoId && snapshot.audioOnly.isPlaying) return { kind: "audio-only" };
  if (snapshot.music.trackId && snapshot.music.isPlaying) return { kind: "music" };
  if (snapshot.short.id && snapshot.short.isPlaying) return { kind: "short", id: snapshot.short.id };
  if (snapshot.video.id && snapshot.video.isPlaying) return { kind: "video", id: snapshot.video.id };

  if (snapshot.audioOnly.videoId) return { kind: "audio-only" };
  if (snapshot.music.trackId) return { kind: "music" };
  if (snapshot.short.id) return { kind: "short", id: snapshot.short.id };
  if (snapshot.video.id) return { kind: "video", id: snapshot.video.id };
  return null;
}
