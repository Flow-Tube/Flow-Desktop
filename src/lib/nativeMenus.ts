import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { readDomThemeAppearance } from "./nativeGlass";
import {
  collectMenu,
  GLASS_EVENT,
  withoutFunctions,
  type GlassHandlers,
  type GlassIslandFrame,
  type GlassMenuSection,
} from "./nativePlayerGlass";

/** The menu reports its end and the pick separately, in either order. */
const PICK_GRACE_MS = 150;

export interface NativeMenuOptions {
  /** A small line above the items. */
  title?: string;
  sections: GlassMenuSection[];
  /** The place on screen the menu grows from. */
  from: GlassIslandFrame;
}

/**
 * Opens a system menu in Liquid Glass (src-tauri/ios/FlowMenusGlass.m) and resolves with what the
 * picked item does, or null when the menu was closed. Rejects when this iOS can't open one from code.
 * A busy phone may answer late: the menu still comes, so only a clear no counts as one.
 */
export async function pickFromNativeMenu({ title, sections, from }: NativeMenuOptions): Promise<(() => void) | null> {
  const handlers: GlassHandlers = new Map();
  collectMenu(sections, handlers);
  let settle: (pick: (() => void) | null) => void = () => {};
  const picked = new Promise<(() => void) | null>((resolve) => {
    settle = resolve;
  });
  const unlisten = await listen<{ type: string; id?: string }>(GLASS_EVENT, ({ payload }) => {
    const handler = payload.type === "tap" && payload.id ? handlers.get(payload.id) : undefined;
    if (handler) settle(() => handler(undefined));
    else if (payload.type === "menuClosed") window.setTimeout(() => settle(null), PICK_GRACE_MS);
  });
  try {
    const spec = { title, dark: readDomThemeAppearance().dark, sections: withoutFunctions(sections), ...from };
    const opened = await invoke<boolean>("ios_glass_show_menu", { spec }).catch(() => true);
    if (!opened) throw new Error("This iOS version has no menus opened from code");
    return await picked;
  } finally {
    unlisten();
  }
}
