import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS, type SettingKey } from "./schema";

export type SubtitleSurface = "video" | "shorts";

const SURFACE_KEY: Record<SubtitleSurface, SettingKey> = {
  video: SETTINGS.SUBTITLES_VIDEOS_ENABLED,
  shorts: SETTINGS.SUBTITLES_SHORTS_ENABLED,
};

/** Closed captions on, and not switched off for this kind of player. A missing switch reads as on. */
export function subtitlesByDefault(values: Record<string, string | undefined>, surface: SubtitleSurface): boolean {
  return values[SETTINGS.SUBTITLES_ENABLED] === "true" && values[SURFACE_KEY[surface]] !== "false";
}

export function useSubtitlesByDefault(surface: SubtitleSurface): boolean {
  return useAppSettingsStore((state) => subtitlesByDefault(state.values, surface));
}
