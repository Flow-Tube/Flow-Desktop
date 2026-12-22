import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { isNativeGlassEnabled } from "./nativeGlass";

/**
 * The full music player's Liquid Glass: floating controls, their menus and the bottom sheets, drawn
 * by UIKit over the web view (src-tauri/ios/FlowPlayerGlass.m). The page describes them as plain
 * objects and hears back by id.
 */

export const GLASS_EVENT = "ios-glass-player";

export interface GlassMenuItem {
  id: string;
  label: string;
  /** An SF Symbol. */
  symbol?: string;
  /** A picture in place of the symbol, as a data URL drawn at three pixels a point. */
  image?: string;
  /** A second, smaller line. */
  detail?: string;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** A submenu in place of an action. */
  sections?: GlassMenuSection[];
  onSelect?: () => void;
}

export interface GlassMenuSection {
  title?: string;
  /** Up to three items side by side, with their symbols above their names. */
  tiles?: boolean;
  items: GlassMenuItem[];
}

export interface GlassButton {
  id: string;
  /** Read by VoiceOver. */
  label: string;
  symbol?: string;
  text?: string;
  /** The symbol's point size. */
  size?: number;
  selected?: boolean;
  menu?: GlassMenuSection[];
  onPress?: () => void;
}

export interface GlassIslandSpec {
  id: string;
  vertical?: boolean;
  items: GlassButton[];
}

export interface GlassIslandFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GlassOption {
  value: string;
  label: string;
  symbol?: string;
  detail?: string;
}

interface GlassRowBase {
  id: string;
  label: string;
  /** Indented under the row above it. */
  nested?: boolean;
  disabled?: boolean;
}

export type GlassSheetRow =
  | (GlassRowBase & { type: "switch"; on: boolean; onChange: (on: boolean) => void })
  | (GlassRowBase & { type: "segmented" | "picker"; value: string; options: GlassOption[]; onChange: (value: string) => void })
  | (GlassRowBase & {
      type: "slider";
      value: number;
      min: number;
      max: number;
      step: number;
      valueLabel: string;
      onChange: (value: number) => void;
    })
  | (GlassRowBase & {
      type: "stepper";
      valueLabel: string;
      lessLabel: string;
      moreLabel: string;
      resetLabel: string;
      /** -1 or 1 for a step, 0 to reset. */
      onChange: (step: number) => void;
    })
  | (GlassRowBase & { type: "note" });

export interface GlassSheetSpec {
  title: string;
  subtitle?: string | null;
  closeLabel: string;
  dark: boolean;
  /** The first size, in points; pulled up, the sheet grows to its content. */
  height: number;
  leading?: GlassButton;
  tiles?: GlassButton[];
  /** The equalizer's response, low to high, each from 0 to 1. */
  curve?: number[];
  chips?: GlassButton[];
  groups: GlassSheetRow[][];
}

type Handler = (value: unknown) => void;
export type GlassHandlers = Map<string, Handler>;

export const withoutFunctions = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_key, inner: unknown) => (typeof inner === "function" ? undefined : inner)));

export function collectMenu(sections: readonly GlassMenuSection[], handlers: GlassHandlers): void {
  for (const item of sections.flatMap((section) => section.items)) {
    if (item.onSelect) handlers.set(item.id, item.onSelect);
    if (item.sections) collectMenu(item.sections, handlers);
  }
}

function collectButtons(buttons: readonly GlassButton[], handlers: GlassHandlers): void {
  for (const button of buttons) {
    if (button.onPress) handlers.set(button.id, button.onPress);
    if (button.menu) collectMenu(button.menu, handlers);
  }
}

/** What UIKit draws for `islands` at their places on screen, and what each id does. */
export function describeIslands(islands: ReadonlyArray<{ spec: GlassIslandSpec; frame: GlassIslandFrame }>): {
  islands: unknown[];
  handlers: GlassHandlers;
} {
  const handlers: GlassHandlers = new Map();
  for (const { spec } of islands) collectButtons(spec.items, handlers);
  return { islands: islands.map(({ spec, frame }) => withoutFunctions({ ...spec, ...frame })), handlers };
}

/** What UIKit draws for a sheet, and what each id does. */
export function describeSheet(sheet: GlassSheetSpec): { spec: unknown; handlers: GlassHandlers } {
  const handlers: GlassHandlers = new Map();
  collectButtons([...(sheet.leading ? [sheet.leading] : []), ...(sheet.tiles ?? []), ...(sheet.chips ?? [])], handlers);
  for (const row of sheet.groups.flat()) {
    if (row.type !== "note") handlers.set(row.id, row.onChange as Handler);
  }
  return { spec: withoutFunctions(sheet), handlers };
}

/** Starts from the clock, so a reloaded page still counts on from the numbers UIKit has seen. */
let islandsSent = Date.now();

/**
 * Commands run in parallel on the way to UIKit, so each carries a number and an older one arriving
 * late is dropped. Otherwise the closed player's "hide" could land after the reopened one's "show".
 */
export function setPlayerIslands(spec: { visible: boolean; animated: boolean; dark: boolean; islands: unknown[] }): Promise<void> {
  islandsSent += 1;
  return invoke("ios_glass_set_player_islands", { spec: { ...spec, order: islandsSent } });
}

interface PlayerGlassEvent {
  type: "tap" | "change" | "sheetDismissed";
  id?: string;
  value?: unknown;
}

/** Runs the handler of whatever was tapped or changed. */
export function usePlayerGlassEvents(handlersRef: { readonly current: GlassHandlers }, onDismissed?: () => void): void {
  const dismissed = useRef(onDismissed);
  dismissed.current = onDismissed;
  useEffect(() => {
    if (!isNativeGlassEnabled()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<PlayerGlassEvent>(GLASS_EVENT, ({ payload }) => {
      if (disposed) return;
      if (payload.type === "sheetDismissed") dismissed.current?.();
      else if (payload.id) handlersRef.current.get(payload.id)?.(payload.value);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [handlersRef]);
}

/**
 * Keeps the native bottom sheet in step with `sheet`; mounted while it is open. `onDismissed` runs
 * once it is gone, whether it was swiped away or closed from here.
 */
export function useNativeGlassSheet(sheet: GlassSheetSpec, onDismissed: () => void): void {
  const { spec, handlers } = describeSheet(sheet);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  usePlayerGlassEvents(handlersRef, onDismissed);
  // A sheet that could not be shown must not leave the page waiting for its end.
  const dismissedRef = useRef(onDismissed);
  dismissedRef.current = onDismissed;
  const json = JSON.stringify(spec);
  useEffect(() => {
    void invoke("ios_glass_set_player_sheet", { spec: JSON.parse(json) as unknown }).catch(() => dismissedRef.current());
  }, [json]);
  useEffect(() => closeNativeGlassSheet, []);
}

export function closeNativeGlassSheet(): void {
  void invoke("ios_glass_set_player_sheet", { spec: null }).catch(() => {});
}
