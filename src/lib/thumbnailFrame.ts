import type { StringKey } from "./i18n/index";
import { SETTINGS } from "./settings/schema";
import type { FramePosition } from "./thumbnailTiers";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

export const THUMBNAIL_FRAME_CHOICES = ["off", "start", "middle", "end"] as const;

export type ThumbnailFrameChoice = (typeof THUMBNAIL_FRAME_CHOICES)[number];

export const THUMBNAIL_FRAME_LABELS: Record<ThumbnailFrameChoice, StringKey> = {
  off: "settings_video_thumbnails_uploader",
  start: "settings_video_thumbnails_start",
  middle: "settings_video_thumbnails_middle",
  end: "settings_video_thumbnails_end",
};

export function thumbnailFrame(value: string | undefined): FramePosition | null {
  return value === "start" || value === "middle" || value === "end" ? value : null;
}

/** The frame cards show instead of the uploader's thumbnail, or null for the uploader's (#1144). */
export function useThumbnailFrame(): FramePosition | null {
  return useAppSettingsStore((state) => thumbnailFrame(state.values[SETTINGS.VIDEO_THUMBNAIL_FRAME]));
}
