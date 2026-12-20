import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";

import { MENU_ENTER_TRANSITION, MENU_EXIT_TRANSITION, prefersReducedMotion } from "../../../lib/motion";

/** Marks a dock button that toggles a menu, so pressing it again closes the menu instead of reopening it. */
export const DOCK_MENU_TRIGGER = { "data-dock-menu-trigger": true } as const;

/**
 * A menu hung above the resting mini player, where the equalizer and volume open, so it never
 * covers the bar. It closes on Escape and on a press anywhere outside it.
 */
export function DockMenu({ open, onClose, className = "", children }: { open: boolean; onClose: () => void; className?: string; children: ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <DockMenuPanel key="dock-menu" onClose={onClose} className={className}>
          {children}
        </DockMenuPanel>
      )}
    </AnimatePresence>
  );
}

function DockMenuPanel({ onClose, className, children }: { onClose: () => void; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close.current();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && (ref.current?.contains(target) || target.closest("[data-dock-menu-trigger]"))) return;
      close.current();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener("pointerdown", onPointer, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("pointerdown", onPointer, { capture: true });
    };
  }, []);

  const scale = prefersReducedMotion() ? 1 : 0.96;
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale }}
      animate={{ opacity: 1, scale: 1, transition: MENU_ENTER_TRANSITION }}
      exit={{ opacity: 0, scale, transition: MENU_EXIT_TRANSITION }}
      style={{ transformOrigin: "bottom right" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
