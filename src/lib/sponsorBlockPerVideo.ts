import { create } from "zustand";

import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSettingsStore } from "../store/useSettingsStore";

/** The one video skipping was turned on for, while "Start with skipping off" is on. */
const useChoice = create<{ onFor: string | null }>(() => ({ onFor: null }));

const startsOff = () => useAppSettingsStore.getState().values[SETTINGS.SPONSORBLOCK_STARTS_OFF] === "true";

/** Whether SponsorBlock acts on this video. */
export function sponsorBlockActsOn(videoId: string | null | undefined): boolean {
  if (!useSettingsStore.getState().sponsorBlockEnabled) return false;
  return !startsOff() || (!!videoId && useChoice.getState().onFor === videoId);
}

/** `sponsorBlockActsOn` the video in the player, following the settings and the choice. */
export function useSponsorBlockActive(): boolean {
  const enabled = useSettingsStore((state) => state.sponsorBlockEnabled);
  const off = useAppSettingsStore((state) => state.values[SETTINGS.SPONSORBLOCK_STARTS_OFF] === "true");
  const onFor = useChoice((state) => state.onFor);
  const videoId = usePlayerStore((state) => state.currentVideo?.id);
  return enabled && (!off || (!!videoId && onFor === videoId));
}

/** The player's button: for this video only while videos start with skipping off, for all of them otherwise. */
export function setSponsorBlockActive(on: boolean, videoId = usePlayerStore.getState().currentVideo?.id): void {
  const settings = useSettingsStore.getState();
  if (!startsOff()) {
    void settings.setSponsorBlockEnabled(on);
    return;
  }
  useChoice.setState({ onFor: on ? (videoId ?? null) : null });
  if (on && !settings.sponsorBlockEnabled) void settings.setSponsorBlockEnabled(true);
}
