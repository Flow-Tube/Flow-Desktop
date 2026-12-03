import { useMemo, useRef } from "react";

import { createPageFollow } from "../../lib/gestures/pageFollow";
import { useSwipeNavigation, type SwipeView } from "../../lib/gestures/useSwipeNavigation";
import { useTrackpadGesturesEnabled } from "../../lib/gestures/trackpadGestures";
import { SwipeEdgeBadge } from "./SwipeEdgeBadge";

/**
 * Two-finger sideways swipes go back or forward: a badge at the page's edge shows how far, and
 * the page itself leans a little with the fingers.
 */
export function SwipeNavigationHost() {
  const enabled = useTrackpadGesturesEnabled();
  const badge = useRef<SwipeView>(null);
  const view = useMemo(() => {
    const follow = createPageFollow();
    return {
      current: {
        update: (delta, progress) => {
          badge.current?.update(delta, progress);
          follow.update(delta, progress);
        },
        end: (outcome) => {
          badge.current?.end(outcome);
          follow.end(outcome);
        },
      } satisfies SwipeView,
    };
  }, []);
  useSwipeNavigation(enabled, view);
  return <SwipeEdgeBadge ref={badge} />;
}
