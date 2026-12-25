import { useEffect, useState } from "react";

import { findOfficialVideo } from "./musicVideo";
import { SETTINGS } from "./settings/schema";
import { resolveStreamInfo } from "./streamResolution";
import { useBoolPref } from "./usePreference";
import type { SongItem } from "../types/music";

const VIDEO_TYPES = new Set(["MUSIC_VIDEO_TYPE_OMV", "MUSIC_VIDEO_TYPE_UGC"]);
/** A song skipped through is not worth a search and a stream. */
const SETTLE_MS = 1500;

/** The playlist of the song's official music video while that is wanted as its moving cover, or null. */
export function useMusicVideoClip(track: SongItem, wanted: boolean): string | null {
  const [enabled] = useBoolPref(SETTINGS.MUSIC_VIDEO_COVERS);
  const [clip, setClip] = useState<{ songId: string; url: string } | null>(null);
  const songId = track.videoId ?? track.id;
  const active = enabled && wanted;

  useEffect(() => {
    if (!active) return;
    let current = true;
    const find = async () => {
      const video = VIDEO_TYPES.has(track.musicVideoType ?? "") ? track : await findOfficialVideo(track);
      const videoId = video?.videoId ?? video?.id;
      if (!current || !videoId) return;
      const { hlsManifestUrl } = await resolveStreamInfo(videoId);
      if (current && hlsManifestUrl) setClip({ songId, url: hlsManifestUrl });
    };
    const timer = window.setTimeout(() => void find().catch((error) => console.warn("Failed to find the music video", error)), SETTLE_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
    // A queue update gives the same song a new object, which must not look it up again.
  }, [active, songId]);

  return active && clip?.songId === songId ? clip.url : null;
}
