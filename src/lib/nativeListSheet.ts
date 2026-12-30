import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { getString } from "./i18n/index";
import { readDomThemeAppearance } from "./nativeGlass";
import { GLASS_EVENT, withoutFunctions, type GlassHandlers } from "./nativePlayerGlass";
import { useUiStore } from "../store/useUiStore";

/**
 * A list in a bottom sheet, drawn by UIKit over the web view (src-tauri/ios/FlowMenusGlass.m): Liquid
 * Glass at its first size, the app's own surface colour once it is pulled up.
 */

export interface ListSheetSwipe {
  id: string;
  label: string;
  /** An SF Symbol. */
  symbol: string;
  onPress: () => void;
}

export interface ListSheetRow {
  id: string;
  title: string;
  subtitle?: string;
  image?: string | null;
  /** An SF Symbol shown until the picture is there, or without one. */
  symbol: string;
  shape: "landscape" | "square";
  mark?: "unread" | "on" | "off";
  onPress: () => void;
  /** The first one sits at the edge and also answers a full swipe. */
  swipe?: ListSheetSwipe[];
}

export interface ListSheetSpec {
  title: string;
  subtitle?: string;
  /** The first size, in points. */
  height: number;
  leading?: { id: string; label: string; onPress: () => void } | null;
  /** A wide button under the list that asks for a name. */
  footer?: {
    id: string;
    label: string;
    symbol: string;
    placeholder: string;
    confirm: string;
    onSubmit: (name: string) => void;
  };
  empty?: { title: string; body?: string } | null;
  sections: { id: string; title?: string; rows: ListSheetRow[] }[];
}

/** What UIKit draws for a list, and what each id does. */
export function describeListSheet(sheet: ListSheetSpec): { spec: Record<string, unknown>; handlers: GlassHandlers } {
  const handlers: GlassHandlers = new Map();
  if (sheet.leading) handlers.set(sheet.leading.id, sheet.leading.onPress);
  if (sheet.footer) handlers.set(sheet.footer.id, sheet.footer.onSubmit as (value: unknown) => void);
  for (const row of sheet.sections.flatMap((section) => section.rows)) {
    handlers.set(`row:${row.id}`, row.onPress);
    for (const swipe of row.swipe ?? []) handlers.set(`${swipe.id}:${row.id}`, swipe.onPress);
  }
  return { spec: withoutFunctions(sheet) as Record<string, unknown>, handlers };
}

/** The page's surface colour as red, green and blue from 0 to 255, whatever notation the theme uses. */
function readSurfaceColor(): number[] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (!context) return [];
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-surface-container-val").trim();
  context.fillRect(0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

/** The page's toasts sit below a native sheet, so an open one shows the current toast itself. */
function useToastNotice(): { notice: { text: string; action?: string } | null; onNotice: () => void } {
  const toast = useUiStore((s) => s.toast);
  const dismissToast = useUiStore((s) => s.dismissToast);
  const action = toast?.actions.find((candidate) => candidate.onSelect);
  return {
    notice: toast ? { text: toast.title ?? toast.message ?? "", action: action?.label } : null,
    onNotice: () => {
      dismissToast(toast?.id);
      action?.onSelect?.();
    },
  };
}

let lastSession = 0;

/** Keeps the native list in step with `sheet` while mounted; `onDismissed` runs once it is gone. */
export function useNativeListSheet(sheet: ListSheetSpec, onDismissed: () => void): void {
  const { spec, handlers } = describeListSheet(sheet);
  const { notice, onNotice } = useToastNotice();
  handlers.set("notice", onNotice);
  const live = useRef({ handlers, onDismissed });
  live.current = { handlers, onDismissed };
  const session = useRef(0);
  if (session.current === 0) session.current = ++lastSession;

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<{ type: string; id?: string; value?: unknown; session?: number }>(GLASS_EVENT, ({ payload }) => {
      if (disposed) return;
      if (payload.type === "listDismissed") {
        if (payload.session === undefined || payload.session === session.current) {
          live.current.onDismissed();
        }
      } else if (payload.type === "tap" && payload.id) {
        live.current.handlers.get(payload.id)?.(payload.value);
      }
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
      if (lastSession === session.current) {
        void invoke("ios_glass_set_list_sheet", { spec: null }).catch(() => {});
      }
    };
  }, []);

  const json = JSON.stringify({ ...spec, notice, closeLabel: getString("close"), cancel: getString("cancel") });
  useEffect(() => {
    const full = {
      ...(JSON.parse(json) as Record<string, unknown>),
      session: session.current,
      dark: readDomThemeAppearance().dark,
      surface: readSurfaceColor(),
    };
    // A list that could not be shown must not leave the page waiting for its end.
    void invoke("ios_glass_set_list_sheet", { spec: full }).catch(() => live.current.onDismissed());
  }, [json]);
}
