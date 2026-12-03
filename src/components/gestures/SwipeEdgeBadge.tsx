import { useImperativeHandle, useRef, type Ref } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { BADGE_COMMIT_PX, BADGE_HIDDEN_PX, PAGE_PANE_ID, badgeFrame, badgeSide } from "../../lib/gestures/swipeBadge";
import type { SwipeView } from "../../lib/gestures/useSwipeNavigation";
import { prefersReducedMotion } from "../../lib/motion";
import { IS_LINUX_RUNTIME } from "../../lib/platform";

/** Longest end transition in App.css, plus a frame. */
const END_MS = 240;

/** Covers the page pane, so the badge and glow are clipped by it and never sit on the side rail. */
function coverPane(el: HTMLElement) {
  const rect = document.getElementById(PAGE_PANE_ID)?.getBoundingClientRect();
  el.style.left = `${rect?.left ?? 0}px`;
  el.style.top = `${rect?.top ?? 0}px`;
  el.style.width = rect ? `${rect.width}px` : "100vw";
  el.style.height = rect ? `${rect.height}px` : "100vh";
}

function writeFrame(el: HTMLElement, inward: number, entry: number, opacity: number) {
  const towardMiddle = el.dataset.side === "left" ? 1 : -1;
  el.style.setProperty("--swipe-x", `${inward * towardMiddle}px`);
  el.style.setProperty("--swipe-entry", String(entry));
  el.style.setProperty("--swipe-opacity", String(opacity));
}

/**
 * The swipe navigation indicator: a round badge that slides in from the pane's edge while a ring
 * fills toward the line, fills with the accent once a lift would navigate, then either moves in
 * and fades (the page changes) or slides back out (cancelled). Driven per frame through `ref`.
 */
export function SwipeEdgeBadge({ ref }: { ref: Ref<SwipeView> }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);

  useImperativeHandle(
    ref,
    () => ({
      update: (delta, progress) => {
        const el = rootRef.current;
        if (!el) return;
        window.clearTimeout(hideTimer.current);
        if (el.hidden || el.dataset.end) {
          delete el.dataset.end;
          coverPane(el);
          el.hidden = false;
        }
        const reduced = prefersReducedMotion();
        el.dataset.side = badgeSide(delta, document.documentElement.dir === "rtl");
        const frame = badgeFrame(progress, reduced);
        writeFrame(el, frame.inward, frame.entry, frame.opacity);
        el.style.setProperty("--swipe-ring", String(frame.ring));
        const ready = String(progress >= 1);
        if (ready === el.dataset.ready) return;
        el.dataset.ready = ready;
        const inner = innerRef.current;
        if (ready === "true" && !reduced && typeof inner?.animate === "function") {
          inner.animate([{ scale: 1 }, { scale: 1.15 }, { scale: 1 }], { duration: 200, easing: "ease-in-out" });
        }
      },
      end: (outcome) => {
        const el = rootRef.current;
        if (!el || el.hidden) return;
        const reduced = prefersReducedMotion();
        el.dataset.end = outcome;
        if (outcome === "commit") {
          el.dataset.ready = "true";
          el.style.setProperty("--swipe-ring", "100");
        }
        const inward = reduced ? 0 : outcome === "commit" ? BADGE_COMMIT_PX : -BADGE_HIDDEN_PX;
        writeFrame(el, inward, 0, 0);
        hideTimer.current = window.setTimeout(() => {
          el.hidden = true;
          delete el.dataset.end;
          el.dataset.ready = "false";
        }, END_MS);
      },
    }),
    [],
  );

  return (
    <div ref={rootRef} hidden aria-hidden="true" data-side="left" data-ready="false" className="swipe-edge">
      {!IS_LINUX_RUNTIME && <div className="swipe-edge-glow" />}
      <div className="swipe-edge-badge">
        <div ref={innerRef} className="relative grid h-10 w-10 place-items-center rounded-full bg-surface-container-high shadow-[0_1px_8px_rgb(0_0_0/0.4)]">
          <span className="swipe-edge-fill absolute inset-0 rounded-full bg-primary" />
          <svg className="absolute inset-0 -rotate-90 text-primary" viewBox="0 0 40 40">
            <circle className="swipe-edge-ring" cx="20" cy="20" r="18.8" pathLength={100} fill="none" stroke="currentColor" strokeWidth="2.4" />
          </svg>
          <ArrowLeft size={20} className="swipe-edge-icon swipe-edge-icon-left relative" />
          <ArrowRight size={20} className="swipe-edge-icon swipe-edge-icon-right relative" />
        </div>
      </div>
    </div>
  );
}
