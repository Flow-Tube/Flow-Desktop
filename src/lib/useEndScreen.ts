import { useEffect, useState } from "react";
import { getVideoEndScreen } from "./api/youtube";
import { parseHiddenChannels } from "./player/endScreen";
import { SETTINGS } from "./settings/schema";
import { setSettingValue, useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import type { EndScreen } from "../types/video";

/** The channels whose end screens stay hidden, as saved in the profile's settings. */
export function useHiddenEndScreenChannels(): string[] {
  const raw = useAppSettingsStore((s) => s.values[SETTINGS.END_SCREEN_HIDDEN_CHANNELS]);
  return parseHiddenChannels(raw);
}

export function hideEndScreensForChannel(channelId: string): Promise<boolean> {
  const hidden = parseHiddenChannels(useAppSettingsStore.getState().values[SETTINGS.END_SCREEN_HIDDEN_CHANNELS]);
  if (hidden.includes(channelId)) return Promise.resolve(true);
  return setSettingValue(SETTINGS.END_SCREEN_HIDDEN_CHANNELS, JSON.stringify([...hidden, channelId]));
}

export function showEndScreensForChannel(channelId: string): Promise<boolean> {
  const hidden = parseHiddenChannels(useAppSettingsStore.getState().values[SETTINGS.END_SCREEN_HIDDEN_CHANNELS]);
  if (!hidden.includes(channelId)) return Promise.resolve(true);
  return setSettingValue(SETTINGS.END_SCREEN_HIDDEN_CHANNELS, JSON.stringify(hidden.filter((id) => id !== channelId)));
}

export function clearHiddenEndScreenChannels(): Promise<boolean> {
  return setSettingValue(SETTINGS.END_SCREEN_HIDDEN_CHANNELS, "[]");
}

/**
 * The video's end screen with Show end screens on, unless its channel's are hidden. It costs a
 * request of its own, so it waits until playback has started and never runs with the setting off,
 * the default. The cards are a nicety, so a failure shows none.
 */
export function useEndScreen(videoId: string | undefined, channelId: string | null | undefined, skip: boolean): EndScreen | null {
  const enabled = useAppSettingsStore((s) => s.values[SETTINGS.SHOW_END_SCREENS] === "true");
  const hiddenChannels = useHiddenEndScreenChannels();
  const channelHidden = Boolean(channelId && hiddenChannels.includes(channelId));
  const started = usePlayerStore((s) => !!videoId && s.playbackStartedVideoId === videoId);
  const wanted = enabled && !skip && started && Boolean(videoId);
  const [loaded, setLoaded] = useState<{ videoId: string; endScreen: EndScreen | null } | null>(null);

  useEffect(() => {
    if (!wanted || !videoId) return;
    let cancelled = false;
    getVideoEndScreen(videoId)
      .then((endScreen) => {
        if (!cancelled) setLoaded({ videoId, endScreen });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ videoId, endScreen: null });
      });
    return () => {
      cancelled = true;
    };
  }, [videoId, wanted]);

  if (!wanted || channelHidden || !loaded || loaded.videoId !== videoId) return null;
  return loaded.endScreen;
}
