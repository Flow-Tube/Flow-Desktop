import { useEffect } from "react";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useChannelShortsStore } from "../store/useChannelShortsStore";
import { SETTINGS } from "./settings/schema";

const cleanChannelId = (id?: string | null) => (id ?? "").replace("channel:", "").trim();

/** Whether Shorts show globally: every Shorts surface answers to this switch unless a channel is whitelisted. */
export function useShortsEnabled(): boolean {
  return useAppSettingsStore((state) => state.values[SETTINGS.SHORTS_CONTENT_ENABLED] !== "false");
}

/** Channels explicitly whitelisted for Shorts while Shorts are globally banned. */
export function useShortsAllowedChannels(): ReadonlySet<string> {
  const allowed = useChannelShortsStore((state) => state.allowed);
  const loaded = useChannelShortsStore((state) => state.loaded);
  useEffect(() => {
    if (!loaded) void useChannelShortsStore.getState().load();
  }, [loaded]);
  return allowed;
}

export function isShortChannelAllowed(
  channelId: string | null | undefined,
  shortsEnabled: boolean,
  allowedChannels?: ReadonlySet<string>,
): boolean {
  if (shortsEnabled) return true;
  const id = cleanChannelId(channelId);
  return Boolean(id && allowedChannels?.has(id));
}

type SettingValues = Partial<Record<string, string>>;

const playsInNormalPlayer = (values: SettingValues) =>
  values[SETTINGS.SHORTS_CONTENT_ENABLED] === "false" || values[SETTINGS.DISABLE_SHORTS_PLAYER] === "true";

/** Whether a Short opens in the normal player: by the viewer's choice, or because Shorts are hidden. */
export function useShortsPlayerDisabled(): boolean {
  return useAppSettingsStore((state) => playsInNormalPlayer(state.values));
}

/** The same answer for code outside a render. */
export function shortsPlayerDisabledNow(): boolean {
  return playsInNormalPlayer(useAppSettingsStore.getState().values);
}

/** A list as it shows with the Show Shorts switch and optional per-channel allowlist. */
export function videosWithShorts<T extends { isShort?: boolean; channelId?: string | null }>(
  videos: T[],
  shortsEnabled: boolean,
  allowedChannels?: ReadonlySet<string>,
): T[] {
  return shortsEnabled
    ? videos
    : videos.filter((video) => !video.isShort || isShortChannelAllowed(video.channelId, false, allowedChannels));
}

/** A channel's tabs without its Shorts tab, unless Shorts show, the tab is kept, or the channel is allowed. */
export function channelTabsFor<T extends { kind: string }>(
  tabs: T[],
  shortsEnabled: boolean,
  keepTab: boolean,
  channelAllowed = false,
): T[] {
  return shortsEnabled || keepTab || channelAllowed ? tabs : tabs.filter((tab) => tab.kind !== "shorts");
}

export function useChannelShortsTabKept(): boolean {
  return useAppSettingsStore((state) => state.values[SETTINGS.CHANNEL_SHORTS_TAB_WHEN_HIDDEN] === "true");
}
