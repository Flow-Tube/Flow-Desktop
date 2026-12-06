import { useEffect, useMemo, useRef, useState } from "react";
import { Check, FastForward, Rewind } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { PLAYER_MENU_ATTR, PLAYER_MENU_OWNER_ATTR } from "../../lib/playerMenuDismiss";
import type { PlaybackRate } from "../../store/usePlayerStore";

const HOVER_CLOSE_DELAY_MS = 140;

const speedOptionLabel = (speed: number) =>
  speed === 1 ? getString("player_menu_speed_normal") : `${speed}x`;

interface SpeedQuickActionProps {
  playbackRate: PlaybackRate;
  speedOptions: PlaybackRate[];
  menuOpen: boolean;
  onSelectPlaybackRate: (rate: PlaybackRate) => void;
  onToggleSpeedMenu: () => void;
}

/**
 * Quick playback speed controls on the player bar (`<<`, `{rate}x`, `>>`):
 * step down/up through configured speed presets, hover the rate pill to pick
 * any preset immediately, or click it to open the player settings Speed pane.
 */
export function SpeedQuickAction({
  playbackRate,
  speedOptions,
  menuOpen,
  onSelectPlaybackRate,
  onToggleSpeedMenu,
}: SpeedQuickActionProps) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const sortedSpeeds = useMemo(
    () => [...speedOptions].sort((a, b) => a - b),
    [speedOptions],
  );
  const prevSpeed = useMemo(() => {
    for (let i = sortedSpeeds.length - 1; i >= 0; i -= 1) {
      if (sortedSpeeds[i]! < playbackRate - 0.001) return sortedSpeeds[i];
    }
    return undefined;
  }, [sortedSpeeds, playbackRate]);
  const nextSpeed = useMemo(
    () => sortedSpeeds.find((speed) => speed > playbackRate + 0.001),
    [sortedSpeeds, playbackRate],
  );

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => clearCloseTimer, []);

  useEffect(() => {
    if (menuOpen) setHoverOpen(false);
  }, [menuOpen]);

  const openOnHover = () => {
    clearCloseTimer();
    if (!menuOpen) setHoverOpen(true);
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setHoverOpen(false), HOVER_CLOSE_DELAY_MS);
  };

  return (
    <div className="hidden items-center sm:flex">
      <button
        type="button"
        title={getString("player_speed_decrease")}
        aria-label={getString("player_speed_decrease")}
        disabled={prevSpeed === undefined}
        onClick={() => {
          if (prevSpeed !== undefined) onSelectPlaybackRate(prevSpeed);
        }}
        className="flex h-7 w-7 items-center justify-center rounded-full text-chrome-white hover:bg-chrome-white/10 disabled:pointer-events-none disabled:opacity-35"
      >
        <Rewind className="h-3.5 w-3.5 fill-current" />
      </button>

      <div
        className="relative flex items-center"
        onMouseEnter={openOnHover}
        onMouseLeave={scheduleClose}
        onKeyDown={(event) => {
          if (event.key === "Escape" && hoverOpen) {
            event.stopPropagation();
            setHoverOpen(false);
          }
        }}
      >
        <button
          type="button"
          {...{ [PLAYER_MENU_OWNER_ATTR]: "" }}
          title={getString("player_menu_speed")}
          aria-label={getString("player_menu_speed")}
          aria-expanded={menuOpen || hoverOpen}
          onClick={() => {
            clearCloseTimer();
            setHoverOpen(false);
            onToggleSpeedMenu();
          }}
          className={`flex h-7 items-center rounded-full px-1.5 text-xs font-bold tabular-nums hover:bg-chrome-white/10 ${
            menuOpen || playbackRate !== 1 ? "text-primary/90" : "text-chrome-white"
          }`}
        >
          {`${playbackRate}x`}
        </button>

        {hoverOpen && !menuOpen && (
          <div
            {...{ [PLAYER_MENU_ATTR]: "" }}
            role="menu"
            aria-label={getString("player_menu_speed")}
            className="absolute bottom-full left-1/2 z-40 mb-2 max-h-64 w-36 -translate-x-1/2 overflow-y-auto rounded-xl border border-chrome-white/10 bg-chrome-popover/95 p-1.5 text-chrome-white select-scrollbar-hidden"
          >
            <div className="space-y-0.5">
              {speedOptions.map((speed) => {
                const selected = Math.abs(playbackRate - speed) < 0.01;
                return (
                  <button
                    key={speed}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelectPlaybackRate(speed);
                      setHoverOpen(false);
                    }}
                    className="flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-start text-sm font-medium text-chrome-zinc-100 transition-colors duration-150 ease-out hover:bg-chrome-white/10"
                  >
                    <span>{speedOptionLabel(speed)}</span>
                    {selected ? <Check size={15} className="shrink-0 text-chrome-white" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        title={getString("player_speed_increase")}
        aria-label={getString("player_speed_increase")}
        disabled={nextSpeed === undefined}
        onClick={() => {
          if (nextSpeed !== undefined) onSelectPlaybackRate(nextSpeed);
        }}
        className="flex h-7 w-7 items-center justify-center rounded-full text-chrome-white hover:bg-chrome-white/10 disabled:pointer-events-none disabled:opacity-35"
      >
        <FastForward className="h-3.5 w-3.5 fill-current" />
      </button>
    </div>
  );
}
