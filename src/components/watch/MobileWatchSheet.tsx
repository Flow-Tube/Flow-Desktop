import { useEffect, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, X } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useVideoBottomPx } from "../../store/useWatchSheetStore";

/** No phone on its side is taller. */
const PHONE_LANDSCAPE_HEIGHT = 540;

const isLandscape = () => typeof window !== "undefined" && window.innerWidth > window.innerHeight;

function useIsLandscape(): boolean {
  const [landscape, setLandscape] = useState(isLandscape);
  useEffect(() => {
    const update = () => setLandscape(isLandscape());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return landscape;
}

export interface MobileWatchSheetProps {
  name: string;
  open: boolean;
  title: string;
  onClose: () => void;
  /** Shows a back arrow, for a page inside the sheet. */
  onBack?: (() => void) | null;
  /** Stays above the scrolling body. */
  toolbar?: ReactNode;
  /** Floats over the bottom of the body. */
  floating?: ReactNode;
  bodyRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

/**
 * The watch page's sheet: right under the video in portrait, a drawer at the side in landscape fullscreen.
 * Which one is open is up to `useWatchSheetStore`, so one always takes the place of another.
 */
export function MobileWatchSheet({ name, open, title, onClose, onBack, toolbar, floating, bodyRef, children }: MobileWatchSheetProps) {
  const videoBottom = useVideoBottomPx(open);
  const isFullscreen = usePlayerStore((s) => s.isVideoFullscreen);
  const landscape = useIsLandscape();
  const drawer = landscape && (isFullscreen || window.innerHeight <= PHONE_LANDSCAPE_HEIGHT);
  const hidden = drawer ? { x: "100%" } : { y: "100%" };
  const side = drawer ? "pe-[max(1rem,env(safe-area-inset-right,0px))] ps-4" : "px-4";

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (drawer || isFullscreen) && (
        <motion.div
          key={`${name}-backdrop`}
          data-flow-overlay="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[349] bg-chrome-black/35"
        />
      )}
      {open && (
        <motion.div
          key={`${name}-${drawer ? "drawer" : "sheet"}`}
          data-flow-overlay="true"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={hidden}
          animate={drawer ? { x: 0 } : { y: 0 }}
          exit={hidden}
          transition={{ type: "spring", damping: 32, stiffness: 360 }}
          style={drawer ? undefined : { top: videoBottom > 0 ? `${videoBottom}px` : "35%" }}
          className={
            drawer
              ? "fixed inset-y-0 end-0 z-[350] flex w-[min(420px,46vw)] max-w-[92vw] flex-col overflow-hidden border-s border-outline-soft bg-surface-container/95 shadow-2xl backdrop-blur-md"
              : "fixed inset-x-0 bottom-0 z-[350] flex flex-col overflow-hidden rounded-t-3xl border-t border-outline-soft bg-surface-container shadow-2xl"
          }
        >
          {!drawer && (
            <div className="flex shrink-0 justify-center pb-1 pt-2.5">
              <div className="h-1 w-10 rounded-full bg-chrome-neutral-500/70" />
            </div>
          )}
          <div
            className={`flex shrink-0 items-center justify-between pb-3 ${side} ${
              drawer ? "border-b border-outline-soft/70 pt-3.5" : "pt-1"
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {onBack && (
                <button
                  type="button"
                  aria-label={getString("topbar_back")}
                  onClick={onBack}
                  className="-ms-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-200 active:bg-surface-container-high"
                >
                  <ChevronLeft className="h-5 w-5 rtl:rotate-180" />
                </button>
              )}
              <h2 className="truncate text-lg font-bold tracking-tight text-chrome-neutral-100">{title}</h2>
            </div>
            <button
              type="button"
              aria-label={getString("close")}
              onClick={onClose}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-200 active:bg-surface-container-high"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {toolbar && <div className={`flex shrink-0 flex-col gap-2.5 pb-3 ${side} ${drawer ? "pt-3" : ""}`}>{toolbar}</div>}
          <div
            ref={bodyRef}
            className={`min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain ${side} ${
              drawer && !toolbar ? "pt-3" : ""
            } ${floating ? "pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]" : "pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]"}`}
          >
            {children}
          </div>
          {floating && (
            <div className="pointer-events-none absolute inset-x-0 bottom-[calc(0.875rem+env(safe-area-inset-bottom,0px))] flex justify-center [&>*]:pointer-events-auto">
              {floating}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
