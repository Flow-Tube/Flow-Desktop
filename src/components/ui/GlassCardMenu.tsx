import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { pickFromNativeMenu } from "../../lib/nativeMenus";
import type { GlassMenuSection } from "../../lib/nativePlayerGlass";
import type { MediaMenuHeader } from "./MediaMenu";

const FADE_MS = 180;
/** Until the menu is there, a tap beside the card would only take the card away from under it. */
const STUCK_MS = 2500;
/** The sizes of a system menu's parts, in points, to leave it the room it needs. */
const MENU_ROW = 42;
const MENU_LINE = 20;
const MENU_TILES = 77;
const MENU_GAP = 21;
/** A longer name takes a second line. */
const MENU_LINE_LENGTH = 24;
/** Between the card and its menu. */
const MENU_DISTANCE = 8;
/** Below this a picture says too little at full width, so it moves beside the title. */
const MIN_PICTURE = 104;

function menuHeight(sections: readonly GlassMenuSection[]): number {
  const heights = sections.map((section) => {
    if (section.tiles) return MENU_TILES;
    const rows = section.items.map((item) => MENU_ROW + (item.label.length > MENU_LINE_LENGTH ? MENU_LINE : 0));
    return rows.reduce((sum, row) => sum + row, section.title ? MENU_ROW : 0);
  });
  return heights.reduce((sum, height) => sum + height, 0) + (sections.length - 1) * MENU_GAP;
}

/** `badge` is a video's length and `avatar` its channel's picture; ios-liquid-glass.py adds both to MediaMenuHeader. */
export type CardMenuHeader = MediaMenuHeader & { badge?: string | null; avatar?: string | null };

interface GlassCardMenuProps {
  header: CardMenuHeader;
  sections: GlassMenuSection[];
  onClose: () => void;
  /** The system can't open a menu from code. */
  onUnavailable: () => void;
}

/**
 * The menu of a card on iOS: the card is lifted out of the dimmed page, so it stays clear what the
 * menu is for, and the system's Liquid Glass menu opens under it.
 */
export function GlassCardMenu({ header, sections, onClose, onUnavailable }: GlassCardMenuProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [pictureHeight, setPictureHeight] = useState<number | null>(null);
  const openedAt = useRef(0);
  const latest = useRef({ sections, onClose, onUnavailable });
  latest.current = { sections, onClose, onUnavailable };
  const wide = Boolean(header.image) && (header.imageShape ?? "landscape") === "landscape";

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const card = cardRef.current;
    if (!frame || !card) return;
    const style = getComputedStyle(frame);
    const room = frame.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
    const text = card.querySelector<HTMLElement>("[data-text]")?.offsetHeight ?? 64;
    const full = (card.clientWidth * 9) / 16;
    const left = Math.min(full, room - text - MENU_DISTANCE - menuHeight(latest.current.sections));
    setPictureHeight(wide && left >= MIN_PICTURE ? left : 0);
  }, [wide]);

  const ready = pictureHeight !== null;
  useEffect(() => {
    const card = cardRef.current;
    if (!ready || !card) return;
    let active = true;
    openedAt.current = Date.now();
    setShown(true);
    // The card is still growing to its size, so its place comes from the layout and not the screen.
    const from = { x: card.offsetLeft + card.offsetWidth - 48, y: card.offsetTop + card.offsetHeight + MENU_DISTANCE, w: 48, h: 1 };
    const open = async () => {
      try {
        const pick = await pickFromNativeMenu({ sections: latest.current.sections, from });
        if (!active) return;
        setShown(false);
        window.setTimeout(() => latest.current.onClose(), FADE_MS);
        pick?.();
      } catch {
        if (active) latest.current.onUnavailable();
      }
    };
    // The second frame comes after the card is on screen, so the menu never precedes it.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => void open());
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [ready]);

  const stacked = wide && pictureHeight !== 0;
  return createPortal(
    <div
      ref={frameRef}
      role="dialog"
      aria-modal="true"
      aria-label={header.title}
      data-flow-overlay="true"
      onClick={(event) => {
        event.stopPropagation();
        if (Date.now() - openedAt.current > STUCK_MS) onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
      className={`fixed inset-0 z-[135] flex items-start justify-center bg-chrome-black/50 px-5 pb-[max(1rem,calc(env(safe-area-inset-bottom,0px)+4px))] pt-[calc(env(safe-area-inset-top,0px)+8px)] backdrop-blur-md transition-opacity duration-200 ease-out ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      <div
        ref={cardRef}
        className={`w-full max-w-[420px] overflow-hidden rounded-3xl bg-surface-container shadow-2xl transition-transform duration-200 ease-out motion-reduce:transition-none ${
          stacked ? "" : "flex items-center gap-3 p-2.5"
        } ${shown ? "scale-100" : "scale-95"}`}
      >
        {header.image ? (
          <div
            style={stacked && pictureHeight ? { height: pictureHeight } : undefined}
            className={`relative shrink-0 bg-surface-container-high ${
              stacked ? "w-full" : `overflow-hidden rounded-2xl ${wide ? "h-[72px] w-32" : header.imageShape === "portrait" ? "h-20 w-14" : "h-[72px] w-[72px]"}`
            }`}
          >
            <img src={header.image} alt="" className="h-full w-full object-cover" />
            {header.badge ? (
              <span className="absolute bottom-1.5 end-1.5 rounded bg-chrome-black/80 px-1 py-px text-[11px] font-medium leading-tight text-chrome-white">
                {header.badge}
              </span>
            ) : null}
          </div>
        ) : null}
        <div data-text className={`flex min-w-0 flex-1 items-center gap-3 ${stacked ? "px-3.5 py-3" : header.image ? "" : "px-2 py-1.5"}`}>
          {stacked && header.avatar ? (
            <img src={header.avatar} alt="" className="h-9 w-9 shrink-0 rounded-full bg-surface-container-high object-cover" />
          ) : null}
          <div className="min-w-0">
            <p dir="auto" className="line-clamp-2 text-[15px] font-semibold leading-snug text-chrome-neutral-100">
              {header.title}
            </p>
            {header.subtitle ? (
              <p dir="auto" className="mt-0.5 truncate text-[13px] text-chrome-neutral-400">
                {header.subtitle}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
