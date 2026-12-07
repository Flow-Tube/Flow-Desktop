import { useMemo } from "react";

import { SETTINGS } from "../settings/schema";
import { parseCustomSpeedPresets } from "../settings/playerRuntime";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";

/** The YouTube player's speed list and slider settings; the speed itself still starts at 1x for every title. */
export function useTitleSpeeds(): { options: number[]; slider: boolean } {
  const enabled = useAppSettingsStore((s) => s.values[SETTINGS.CUSTOM_SPEEDS_ENABLED] === "true");
  const presets = useAppSettingsStore((s) => s.values[SETTINGS.CUSTOM_SPEED_PRESETS] ?? "");
  const slider = useAppSettingsStore((s) => s.values[SETTINGS.SPEED_SLIDER_ENABLED] === "true");
  const options = useMemo(() => parseCustomSpeedPresets(presets, enabled), [presets, enabled]);
  return { options, slider };
}

/** The next listed speed above or below the current one, which the slider may have left between two. */
export function stepSpeed(options: readonly number[], current: number, direction: 1 | -1): number | null {
  const next = direction === 1 ? options.find((rate) => rate > current) : [...options].reverse().find((rate) => rate < current);
  return next ?? null;
}
