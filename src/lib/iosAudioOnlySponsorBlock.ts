import { invoke } from "@tauri-apps/api/core";

import { getSponsorBlockSegments, type SponsorBlockSegment } from "./api/foss";
import { recapSponsorSkip } from "./recap/recapQueue";
import { isPrivatePlay } from "../store/usePrivatePlayStore";
import { sponsorBlockActsOn } from "./sponsorBlockPerVideo";
import { segmentAction } from "./sponsorBlockPolicy";
import { useSettingsStore, type SponsorBlockCategory } from "../store/useSettingsStore";

let segments: SponsorBlockSegment[] = [];
/** Counted in the stats once per video, however often a rewind brings a segment back. */
const counted = new Set<string>();

/** Forgets the last video's segments; the native player drops its own when it opens another. */
export function clearListeningSegments(): void {
  segments = [];
  counted.clear();
}

/** The segments of a video as the settings want them, or none: SponsorBlock never holds playback up. */
export async function loadListeningSegments(videoId: string): Promise<SponsorBlockSegment[]> {
  try {
    await useSettingsStore.getState().loadSettings();
    return sponsorBlockActsOn(videoId) ? await getSponsorBlockSegments(videoId, useSettingsStore.getState().serverUrl) : [];
  } catch (error) {
    console.warn("Failed to load the SponsorBlock segments of what is listened to", error);
    return [];
  }
}

/**
 * Hands the segments to the native player, which skips them by itself: iOS suspends this page while the
 * phone is locked. What only shows a button in the player has no place here and is played.
 */
export async function sendListeningSegments(loaded: SponsorBlockSegment[]): Promise<void> {
  segments = loaded;
  const { sponsorBlockActions } = useSettingsStore.getState();
  const acted = loaded.flatMap((segment) => {
    const action = segmentAction(segment, sponsorBlockActions);
    const [start, end] = segment.segment;
    return end > start && (action === "skip" || action === "skip_once" || action === "mute")
      ? [{ uuid: segment.UUID, start, end, action }]
      : [];
  });
  if (acted.length > 0) await invoke("ios_carplay_audio_only_set_segments", { segments: acted }).catch(() => {});
}

/** The native player skipped or muted this segment. */
export function countListeningSegment(uuid: string, video: { videoId: string; channelName: string }): void {
  const segment = segments.find((candidate) => candidate.UUID === uuid);
  if (!segment || counted.has(uuid)) return;
  counted.add(uuid);
  const seconds = Math.max(0, segment.segment[1] - segment.segment[0]);
  void useSettingsStore.getState().incrementStats(segment.category as SponsorBlockCategory, seconds);
  if (!isPrivatePlay("video", video.videoId)) recapSponsorSkip(video, segment.category, seconds * 1000);
}
