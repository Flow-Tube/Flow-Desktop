import type { CSSProperties, Ref } from "react";

import type { ControlledDevice } from "../../../lib/live/usePlayOn";
import type { MiniBarButton, MiniPlayerLook } from "../../../lib/music/miniPlayerLook";
import type { SongItem } from "../../../types/music";
import type { MusicMenuAction, useMusicContextMenu } from "../MusicCardMenu";

/** The popover hung above the resting bar, if any. */
export type DockPopover = null | "eq" | "vol" | "sleep" | "playOn";

/** What the mini player shows and the state its buttons read, shared by the Pill and Classic bodies. */
export interface DockModel {
  shown: { thumbnail: string | null | undefined; title: string; by: string };
  track: SongItem | null;
  /** The device this one controls, when the dock shows its music. */
  away: ControlledDevice | null;
  playing: boolean;
  busy: boolean;
  muted: boolean;
  eqActive: boolean;
  popover: DockPopover;
  setPopover: (update: (current: DockPopover) => DockPopover) => void;
  accentActive: CSSProperties;
  volumeRef: Ref<HTMLButtonElement>;
  menu: ReturnType<typeof useMusicContextMenu>;
  menuActions: MusicMenuAction[];
  buttons: MiniBarButton[];
  look: MiniPlayerLook;
}
