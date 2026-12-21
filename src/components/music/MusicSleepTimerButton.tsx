import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Moon } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { MENU_ENTER_TRANSITION, MENU_EXIT_TRANSITION, prefersReducedMotion } from "../../lib/motion";
import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref } from "../../lib/usePreference";
import { useSleepTimerStatus } from "../../lib/useSleepTimerStatus";
import { useSleepTimerStore } from "../../store/useSleepTimerStore";
import { SleepTimerPanel } from "../sleep/SleepTimerPanel";
import { HapticButton } from "./HapticButton";
import { GROUP_BUTTON, GROUP_BUTTON_ACTIVE, NO_TAP_SCALE } from "./player/PlayerButtonGroup";

/** The music sleep timer's menu, drawn like the lyrics menu. */
export const SLEEP_TIMER_MENU = "w-80 rounded-lg border border-outline-soft bg-surface-container-high p-1.5 text-sm";

/** The full player's optional sleep timer button in its top group (a setting, off by default, as on Android). */
export function MusicSleepTimerButton() {
  const [enabled] = useBoolPref(SETTINGS.MUSIC_SLEEP_TIMER_BUTTON, false);
  const active = useSleepTimerStore((s) => s.mode !== "off");
  const status = useSleepTimerStatus();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener("pointerdown", onPointer, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("pointerdown", onPointer, { capture: true });
    };
  }, [open]);

  if (!enabled) return null;
  const scale = prefersReducedMotion() ? 1 : 0.96;

  return (
    <div ref={rootRef} className="relative">
      <HapticButton
        onClick={() => setOpen((v) => !v)}
        title={status.detail ?? getString("sleep_timer")}
        aria-label={getString("sleep_timer")}
        aria-haspopup="menu"
        aria-expanded={open}
        whileTap={NO_TAP_SCALE}
        className={open || active ? GROUP_BUTTON_ACTIVE : GROUP_BUTTON}
      >
        <Moon className="h-5 w-5" fill={active ? "currentColor" : "none"} />
      </HapticButton>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale }}
            animate={{ opacity: 1, scale: 1, transition: MENU_ENTER_TRANSITION }}
            exit={{ opacity: 0, scale, transition: MENU_EXIT_TRANSITION }}
            style={{ transformOrigin: "top right" }}
            className={`absolute end-0 top-full z-30 mt-2 ${SLEEP_TIMER_MENU}`}
          >
            <SleepTimerPanel tone="music" onDone={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
