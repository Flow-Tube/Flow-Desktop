import { useNavigate } from "react-router-dom";

import type { PlayOnDevice } from "../../../../lib/live/devices";
import { usePlayOn, usePlayOnAvailable } from "../../../../lib/live/usePlayOn";
import { getString } from "../../../../lib/i18n/index";
import type { GlassMenuItem, GlassMenuSection } from "../../../../lib/nativePlayerGlass";
import { SLEEP_TIMER_PRESETS } from "../../../../lib/sleepTimer";
import { useMusicPlayerStore } from "../../../../store/useMusicPlayerStore";
import { usePlayOnStore } from "../../../../store/usePlayOnStore";
import { prefersQuitOnExpiry, useSleepTimerStore } from "../../../../store/useSleepTimerStore";
import { useUiStore } from "../../../../store/useUiStore";
import type { MusicMenuAction } from "../../MusicCardMenu";

const SONG_COUNTS = [1, 2, 3, 5, 8, 10] as const;

const SYMBOLS: Record<string, string> = {
  "start-radio": "dot.radiowaves.left.and.right",
  "watch-video": "play.rectangle",
  "play-incognito": "eyeglasses",
  "view-artist": "music.mic",
  "view-album": "square.stack",
  "add-to-album": "plus",
  download: "arrow.down.circle",
  share: "square.and.arrow.up",
  details: "info.circle",
  "animated-artwork": "sparkles",
  "crossfade-pause": "waveform",
  "not-interested": "hand.thumbsdown",
  "block-artist": "nosign",
};
const TILES = ["download", "add-to-album", "share"];
const EXTRAS = ["details", "animated-artwork", "crossfade-pause"];

/** A song credited to several artists has one "view artist" action each, with the id appended. */
const kindOf = (action: MusicMenuAction) => (action.id.startsWith("view-artist") ? "view-artist" : action.id);

const toItem = (action: MusicMenuAction): GlassMenuItem => ({
  id: `song-${action.id}`,
  label: action.label,
  symbol: SYMBOLS[kindOf(action)],
  danger: action.danger || action.id === "block-artist",
  onSelect: () => void action.onSelect(),
});

/** The song's actions as a native menu: three tiles, where to go, then the timer, details and blocks. */
export function songMenu(actions: readonly MusicMenuAction[], sleepTimer: GlassMenuItem): GlassMenuSection[] {
  const pick = (test: (kind: string, action: MusicMenuAction) => boolean) =>
    actions.filter((action) => test(kindOf(action), action)).map(toItem);
  const placed = (kind: string) => TILES.includes(kind) || EXTRAS.includes(kind);
  return [
    { tiles: true, items: TILES.flatMap((id) => pick((kind) => kind === id)) },
    { items: pick((kind, action) => !placed(kind) && action.group !== "feed") },
    { items: [sleepTimer, ...pick((kind) => EXTRAS.includes(kind))] },
    { items: pick((_kind, action) => action.group === "feed") },
  ].filter((section) => section.items.length > 0);
}

/** The sleep timer as a submenu, naming when a running one ends. */
export function useSleepTimerMenu(): GlassMenuItem {
  const mode = useSleepTimerStore((s) => s.mode);
  const endsAt = useSleepTimerStore((s) => s.endsAt);
  const remainingSongs = useSleepTimerStore((s) => s.remainingSongs);
  const { start, startEndOfSong, startSongs, cancel } = useSleepTimerStore.getState();

  const songs = (count: number) => (count === 1 ? getString("sleep_timer_songs_one") : getString("sleep_timer_songs_count", count));
  // The end as a clock time stays true while the menu is open, unlike the minutes left.
  const detail =
    mode === "timer" && endsAt !== null
      ? new Date(endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : mode === "endOfSong"
        ? getString("sleep_timer_end_of_song")
        : mode === "songs" && remainingSongs !== null
          ? songs(remainingSongs)
          : getString("sleep_timer_off");

  return {
    id: "sleep-timer",
    label: getString("sleep_timer"),
    symbol: mode === "off" ? "moon" : "moon.fill",
    detail,
    sections: [
      {
        items:
          mode === "off" ? [] : [{ id: "sleep-off", label: getString("sleep_timer_turn_off"), symbol: "xmark", danger: true, onSelect: cancel }],
      },
      {
        items: [
          ...SLEEP_TIMER_PRESETS.map((minutes) => ({
            id: `sleep-${minutes}`,
            label: getString("sleep_timer_minutes", minutes),
            onSelect: () => start(minutes, prefersQuitOnExpiry()),
          })),
          {
            id: "sleep-end-of-song",
            label: getString("sleep_timer_end_of_song"),
            checked: mode === "endOfSong",
            onSelect: () => startEndOfSong(prefersQuitOnExpiry()),
          },
        ],
      },
      {
        items: [
          {
            id: "sleep-songs",
            label: getString("sleep_timer_by_songs"),
            sections: [
              {
                items: SONG_COUNTS.map((count) => ({
                  id: `sleep-songs-${count}`,
                  label: songs(count),
                  checked: mode === "songs" && remainingSongs === count,
                  onSelect: () => startSongs(count, prefersQuitOnExpiry()),
                })),
              },
            ],
          },
        ],
      },
    ],
  };
}

const DEVICE_SYMBOLS: Record<string, string> = { phone: "iphone", desktop: "desktopcomputer" };

/** "Play on" as a menu of the linked devices; null while no other one can be reached. */
export function usePlayOnMenu(): GlassMenuSection[] | null {
  const available = usePlayOnAvailable();
  const { devices, active } = usePlayOn();
  const pickDevice = usePlayOnStore((state) => state.pick);
  const movingTo = usePlayOnStore((state) => state.movingTo);
  const showToast = useUiStore((state) => state.showToast);
  const navigate = useNavigate();
  if (!available) return null;

  const nameOf = (device: PlayOnDevice) => (device.thisDevice ? getString("play_on_this_device") : device.name);
  const detailOf = (device: PlayOnDevice) => {
    if (device.did === movingTo) return getString("play_on_moving");
    if (device.group === "offline") return getString("play_on_offline");
    if (device.group === "playing") return device.now?.title ?? getString("play_on_playing_now");
    return device.now?.title ? getString("play_on_paused", device.now.title) : getString("play_on_ready");
  };
  return [
    {
      title: getString("play_on_title"),
      items: devices.map((device) => ({
        id: `device-${device.did}`,
        label: nameOf(device),
        detail: detailOf(device),
        symbol: DEVICE_SYMBOLS[device.kind] ?? "hifispeaker",
        checked: device.did === active?.did,
        disabled: movingTo !== null || device.group === "offline" || (device.thisDevice && device.did === active?.did),
        onSelect: () => {
          pickDevice(device).catch((error: unknown) =>
            showToast({
              variant: "error",
              message: getString("play_on_failed", nameOf(device), error instanceof Error ? error.message : String(error)),
            }),
          );
        },
      })),
    },
    {
      items: [
        {
          id: "device-manage",
          label: getString("play_on_manage"),
          symbol: "gearshape",
          onSelect: () => {
            // The full player would otherwise stay over the page it opens.
            useMusicPlayerStore.getState().closeOverlay();
            navigate("/sync");
          },
        },
      ],
    },
  ];
}
