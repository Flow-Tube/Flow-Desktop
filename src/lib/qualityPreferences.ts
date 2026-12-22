import { useMemo, useRef } from "react";

import { useAppSettingsStore, setSettingValue } from "../store/useAppSettingsStore";
import type { StreamVariant } from "../types/video";
import { nativeCodecSupport } from "./nativeCodecs";
import { isOnMobileData } from "./nativeNetwork";
import { startPlan, type QualityPreferences } from "./nativeQualityMenu";
import { variantHeight } from "./qualityTier";
import { SETTINGS, type SettingKey } from "./settings/schema";
import { selectPreferredStreamVariant } from "./settings/playerRuntime";
import { getSettingDefinition } from "./settings/values";

const read = (key: SettingKey) => useAppSettingsStore.getState().values[key] ?? getSettingDefinition(key).defaultValue;

const useSetting = (key: SettingKey) =>
  useAppSettingsStore((state) => state.values[key] ?? getSettingDefinition(key).defaultValue);

/** The quality setting for the connection the phone has right now. */
const videoQualityKey = () => (isOnMobileData() ? SETTINGS.DEFAULT_QUALITY_CELLULAR : SETTINGS.DEFAULT_QUALITY_WIFI);

export function qualityPreferences(): QualityPreferences {
  return {
    quality: read(videoQualityKey()),
    codec: read(SETTINGS.DEFAULT_VIDEO_CODEC),
    fallbackCodec: read(SETTINGS.FALLBACK_VIDEO_CODEC),
    limitTo30Fps: read(SETTINGS.LIMIT_30_FPS) === "true",
  };
}

/** A pick kept as the setting: the video it was picked in already plays it. */
let remembered: { videoId: string; quality: string } | null = null;

/**
 * The quality `videoId` starts in. A change in Settings applies to the video playing, as it always has;
 * moving between Wi-Fi and mobile data, or a pick that is remembered, only counts from the next video.
 */
export function useStartQuality(videoId: string | undefined): QualityPreferences {
  const key = useMemo(videoQualityKey, [videoId]);
  const quality = useSetting(key);
  const codec = useSetting(SETTINGS.DEFAULT_VIDEO_CODEC);
  const fallbackCodec = useSetting(SETTINGS.FALLBACK_VIDEO_CODEC);
  const limitTo30Fps = useSetting(SETTINGS.LIMIT_30_FPS) === "true";
  const held = useRef({ videoId, quality });
  if (held.current.videoId !== videoId) held.current = { videoId, quality };
  const alreadyPlays = remembered?.videoId === videoId && remembered?.quality === quality;
  if (!alreadyPlays) held.current.quality = quality;
  const start = held.current.quality;
  return useMemo(
    () => ({ quality: start, codec, fallbackCodec, limitTo30Fps }),
    [start, codec, fallbackCodec, limitTo30Fps],
  );
}

/** The Shorts quality for the connection the Short was opened on. */
export function useShortsStartQuality(videoId: string): string {
  const key = useMemo(
    () => (isOnMobileData() ? SETTINGS.SHORTS_QUALITY_CELLULAR : SETTINGS.SHORTS_QUALITY_WIFI),
    [videoId],
  );
  return useSetting(key);
}

/** The stream the menu marks as playing when a video starts; on iOS, the one the native player opens. */
export function selectStartVariant(
  variants: StreamVariant[],
  preferences: QualityPreferences,
  canUseAdaptive: boolean,
): StreamVariant | null {
  const support = nativeCodecSupport();
  if (support) return startPlan(variants, preferences, support).variant;
  return selectPreferredStreamVariant(variants, preferences.quality, preferences.codec, canUseAdaptive);
}

/** Keeps a pick from the player's menu as the setting for this kind of connection, when asked to. */
export function rememberPickedQuality(videoId: string | undefined, variant: StreamVariant | "auto"): void {
  if (!videoId || read(SETTINGS.REMEMBER_VIDEO_QUALITY) !== "true") return;
  const height = variant === "auto" ? null : variantHeight(variant);
  remembered = { videoId, quality: height ? `${height}p` : "Auto" };
  void setSettingValue(videoQualityKey(), remembered.quality);
}
