import { useMemo, type RefObject } from "react";
import { deArrowThumbnail } from "../../lib/api/foss";
import { SETTINGS } from "../../lib/settings/schema";
import { resolveYoutubeThumbnailCandidates } from "../../lib/thumbnails";
import { useDeArrowOverrideState } from "../../lib/useDeArrowOverride";
import { useImageFallback } from "../../lib/useImageFallback";
import { useThumbnailFrame } from "../../lib/thumbnailFrame";
import { useOriginalTitle } from "../../lib/useOriginalTitle";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import type { VideoSummary } from "../../types/video";
import { canShowFrame, cardThumbnail } from "./cardThumbnail";

interface CardArtOptions {
  isChannel?: boolean;
  isLocalFile?: boolean;
  isLive?: boolean;
  /** The widest the thumbnail is drawn, in CSS px, so it loads the smallest file that stays sharp. */
  thumbnailWidth?: number;
  /** A feed passes its card so lookups wait until it nears the screen; without one they start at once. */
  nearRef?: RefObject<Element | null>;
}

/**
 * The title and thumbnail a video is shown with: DeArrow's when it has them, then the original
 * title, then YouTube's. Shared so every place showing the same video shows it the same way.
 */
export function useCardArt(
  video: VideoSummary,
  { isChannel = false, isLocalFile = false, isLive = !!video.isLive, thumbnailWidth, nearRef }: CardArtOptions = {},
) {
  const dearrowEnabled = useSettingsStore((s) => s.dearrowEnabled);
  // Cached and de-duplicated across cards and remounts by the hook, so it is one IPC per video, not per mount.
  const { override, settled } = useDeArrowOverrideState(
    isChannel || isLocalFile ? null : video.id,
    dearrowEnabled,
    nearRef,
  );
  const overriddenTitle = override?.title || null;
  const randomFrame = useAppSettingsStore((state) => state.values[SETTINGS.DEARROW_RANDOM_FRAME] !== "false");
  const thumbnailsOnlySetting = useAppSettingsStore((state) => state.values[SETTINGS.DEARROW_THUMBNAILS_ONLY] === "true");
  const thumbnailsOnly = dearrowEnabled && thumbnailsOnlySetting;
  const pickedFrame = useThumbnailFrame();
  const kind = { isShort: video.isShort, isLive, isUpcoming: video.isUpcoming, isLocalFile, isChannel };
  const framePosition = canShowFrame(kind) ? pickedFrame : null;
  const thumbnail = cardThumbnail(
    kind,
    deArrowThumbnail(video.id, override, {
      // A picked frame takes the place of DeArrow's random one; what people submitted still wins.
      randomFrame: (randomFrame || thumbnailsOnly) && !framePosition,
      cardDurationSeconds: video.durationSeconds,
      liveOrUpcoming: isLive || !!video.isUpcoming,
    }),
    settled,
    thumbnailsOnly || framePosition !== null,
  );

  // Asked only once DeArrow has none to give: its title would replace this one.
  const originalTitle = useOriginalTitle(
    isChannel || isLocalFile || overriddenTitle || !settled ? null : video.id,
    nearRef,
  );
  const candidates = useMemo(
    () => thumbnail.hold ? [] : resolveYoutubeThumbnailCandidates(video.id, video.thumbnailUrl, thumbnailWidth, {
      url: thumbnail.url,
      youTubeFrames: thumbnail.youTubeFrames,
      framePosition,
    }),
    [framePosition, thumbnailWidth, thumbnail.hold, thumbnail.url, thumbnail.youTubeFrames, video.id, video.thumbnailUrl],
  );

  return {
    title: overriddenTitle || originalTitle || video.title,
    thumbnail: useImageFallback(candidates),
  };
}
