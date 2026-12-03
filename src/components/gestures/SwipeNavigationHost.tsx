import { useMemo, useRef } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { useSwipeNavigation, type SwipeView } from "../../lib/gestures/useSwipeNavigation";
import { useTrackpadGesturesEnabled } from "../../lib/gestures/trackpadGestures";

/** An arrow at the edge fills in as the fingers travel; lifting past the line changes the page. */
export function SwipeNavigationHost() {
  const enabled = useTrackpadGesturesEnabled();
  const ref = useRef<HTMLDivElement>(null);
  const view = useMemo(
    () => ({
      current: {
        update: (delta, progress) => {
          const el = ref.current;
          if (!el) return;
          const shown = Math.min(1, progress);
          el.dataset.dir = delta < 0 ? "back" : "forward";
          el.dataset.ready = String(progress >= 1);
          el.hidden = false;
          el.style.opacity = String(0.3 + shown * 0.7);
          el.style.transform = `translateY(-50%) scale(${0.7 + shown * 0.3})`;
        },
        end: () => {
          if (ref.current) ref.current.hidden = true;
        },
      } satisfies SwipeView,
    }),
    [],
  );
  useSwipeNavigation(enabled, view);

  return (
    <div
      ref={ref}
      hidden
      aria-hidden="true"
      data-dir="back"
      // Placed with an inline transform only: Tailwind's translate classes would multiply with it.
      className="group pointer-events-none fixed top-1/2 z-[90] grid h-11 w-11 place-items-center rounded-full border border-chrome-neutral-800 bg-surface-container-high text-chrome-neutral-100 data-[dir=back]:start-3 data-[dir=forward]:end-3 data-[ready=true]:bg-primary data-[ready=true]:text-on-primary [&[hidden]]:hidden"
    >
      <ArrowLeft size={20} className="hidden group-data-[dir=back]:block rtl:-scale-x-100" />
      <ArrowRight size={20} className="hidden group-data-[dir=forward]:block rtl:-scale-x-100" />
    </div>
  );
}
