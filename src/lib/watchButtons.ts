import type { StringKey } from "./i18n/index";

/** The buttons under a video, by the ids their setting keeps. */
export const WATCH_BUTTONS = {
  like: "ios_watch_button_like",
  listen: "ios_audio_only_listen",
  share: "share",
  save: "save",
  download: "download",
  note: "ios_watch_button_note",
  watched: "menu_mark_watched",
} as const satisfies Record<string, StringKey>;

export type WatchButton = keyof typeof WATCH_BUTTONS;

export interface WatchButtonPlace {
  id: WatchButton;
  shown: boolean;
}

const isWatchButton = (id: string): id is WatchButton => id in WATCH_BUTTONS;

/**
 * The buttons in their order from "like,share,-note", where a minus hides one. A button that came with an
 * update isn't in a list saved before it, so it goes last, shown.
 */
export function parseWatchButtons(value: string): WatchButtonPlace[] {
  const places: WatchButtonPlace[] = [];
  for (const entry of value.split(",")) {
    const shown = !entry.startsWith("-");
    const id = shown ? entry : entry.slice(1);
    if (isWatchButton(id) && !places.some((place) => place.id === id)) places.push({ id, shown });
  }
  for (const id of Object.keys(WATCH_BUTTONS) as WatchButton[]) {
    if (!places.some((place) => place.id === id)) places.push({ id, shown: true });
  }
  return places;
}

export const serializeWatchButtons = (places: WatchButtonPlace[]): string =>
  places.map(({ id, shown }) => (shown ? id : `-${id}`)).join(",");
