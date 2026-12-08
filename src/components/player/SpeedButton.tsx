import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

import { interfaceDir } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import type { PlaybackRate } from "../../store/usePlayerStore";
import { speedLabel } from "./PlayerSettingsMenu";

const ROW =
  "flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-start text-sm font-medium transition-colors duration-200 ease-out hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

interface SpeedButtonProps {
  rate: PlaybackRate;
  options: readonly PlaybackRate[];
  onSelect: (rate: PlaybackRate) => void;
  /** Told when the list opens and closes, so the bar stays up while it shows. */
  onOpenChange: (open: boolean) => void;
}

/**
 * The player bar's speed pill. A mouse over it shows the speeds; a click or Enter pins the list
 * open for the keyboard and touch, and Escape, a pick or a press elsewhere closes it.
 */
export function SpeedButton({ rate, options, onSelect, onOpenChange }: SpeedButtonProps) {
  const [openedBy, setOpenedBy] = useState<"hover" | "click" | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const open = openedBy !== null;

  useEffect(() => {
    onOpenChange(open);
  }, [onOpenChange, open]);
  useEffect(() => () => onOpenChange(false), [onOpenChange]);

  useEffect(() => {
    if (openedBy !== "click") return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpenedBy(null);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    return () => document.removeEventListener("pointerdown", closeOutside, true);
  }, [openedBy]);

  const pick = (speed: PlaybackRate) => {
    onSelect(speed);
    setOpenedBy(null);
  };

  return (
    <span
      ref={rootRef}
      className="relative hidden sm:flex"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && !open) setOpenedBy("hover");
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && openedBy === "hover") setOpenedBy(null);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // The player would take Escape to leave fullscreen; here it only closes the list.
        event.stopPropagation();
        setOpenedBy(null);
      }}
    >
      <button
        type="button"
        title={getString("player_menu_speed")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpenedBy((current) => (current === "click" ? null : "click"))}
        className="flex h-7 items-center rounded-full px-2 text-xs font-bold tabular-nums text-chrome-white hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {`${rate}x`}
      </button>
      {open && (
        // Padding rather than margin bridges the gap, so the pointer can travel up to the list without it closing.
        <span className="absolute bottom-full left-1/2 z-50 -translate-x-1/2 pb-2">
          <span
            role="menu"
            aria-label={getString("player_menu_speed")}
            dir={interfaceDir()}
            className="flex max-h-72 w-32 flex-col overflow-y-auto rounded-xl border border-chrome-white/10 bg-chrome-popover/95 p-1.5 text-chrome-white shadow-2xl select-scrollbar-hidden animate-fade-in"
          >
            {[...options].reverse().map((speed) => (
              <button
                key={speed}
                type="button"
                role="menuitemradio"
                aria-checked={speed === rate}
                onClick={() => pick(speed)}
                className={ROW}
              >
                <span>{speedLabel(speed)}</span>
                {speed === rate && <Check size={16} className="shrink-0" />}
              </button>
            ))}
          </span>
        </span>
      )}
    </span>
  );
}
