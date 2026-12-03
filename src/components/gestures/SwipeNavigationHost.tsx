import { useRef } from "react";

import { useSwipeNavigation, type SwipeView } from "../../lib/gestures/useSwipeNavigation";
import { useTrackpadGesturesEnabled } from "../../lib/gestures/trackpadGestures";
import { SwipeEdgeBadge } from "./SwipeEdgeBadge";

/** Two-finger sideways swipes go back or forward; a badge at the page's edge shows how far. */
export function SwipeNavigationHost() {
  const enabled = useTrackpadGesturesEnabled();
  const view = useRef<SwipeView>(null);
  useSwipeNavigation(enabled, view);
  return <SwipeEdgeBadge ref={view} />;
}
