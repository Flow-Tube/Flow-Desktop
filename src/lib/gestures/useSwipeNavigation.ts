import { useEffect, type RefObject } from "react";

import { activeTab, useTabsStore } from "../../store/useTabsStore";
import { feedSwipe, newSwipe, swipeCommits, swipeProgress, type Swipe } from "./swipeModel";
import { swipeHistoryDelta, swipeMayNavigate, wheelNaturalScrolling } from "./swipeNav";
import { GESTURE_GAP_MS, newWheelGestureState, trackWheelGesture, wheelPixels } from "./wheelAxis";

export type SwipeOutcome = "commit" | "cancel";

/** What the swipe draws. Written to directly, at most once a frame, so a swipe renders no React. */
export interface SwipeView {
  update: (delta: -1 | 1, progress: number) => void;
  end: (outcome: SwipeOutcome) => void;
}

function canGo(delta: -1 | 1): boolean {
  const tab = activeTab(useTabsStore.getState());
  return delta < 0 ? tab.index > 0 : tab.index < tab.entries.length - 1;
}

/**
 * A two-finger sideways swipe goes back or forward in the tab's history. The decision waits for
 * the fingers to lift (see swipeModel.ts); the momentum that follows does nothing.
 */
export function useSwipeNavigation(enabled: boolean, view: RefObject<SwipeView | null>) {
  useEffect(() => {
    if (!enabled) return;
    const gesture = newWheelGestureState();
    let decided = false;
    let swipe: Swipe | null = null;
    let delta: -1 | 1 = -1;
    let frame = 0;
    let gap: number | undefined;

    const draw = () => {
      frame = 0;
      if (swipe) view.current?.update(delta, swipeProgress(swipe));
    };

    const finish = (abandon = false) => {
      window.clearTimeout(gap);
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (!swipe) return;
      const commits = !abandon && swipeCommits(swipe);
      swipe = null;
      gesture.done = true;
      view.current?.end(commits ? "commit" : "cancel");
      if (commits) useTabsStore.getState().go(delta);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.timeStamp - gesture.lastAt > GESTURE_GAP_MS) {
        finish();
        decided = false;
      }
      trackWheelGesture(gesture, event.deltaX, event.deltaY, event.deltaMode, event.timeStamp);
      if (gesture.axis !== "x" || gesture.done) return;

      if (!decided) {
        decided = true;
        delta = swipeHistoryDelta(gesture.travel, document.documentElement.dir === "rtl", wheelNaturalScrolling(event));
        if (!swipeMayNavigate(event.target, event.deltaX) || !canGo(delta)) {
          gesture.done = true;
          return;
        }
        swipe = newSwipe(gesture.travel, event.timeStamp);
      } else if (swipe && feedSwipe(swipe, wheelPixels(event.deltaX, event.deltaMode), event.timeStamp, true)) {
        finish();
        return;
      }

      if (!frame) frame = requestAnimationFrame(draw);
      window.clearTimeout(gap);
      gap = window.setTimeout(() => finish(), GESTURE_GAP_MS);
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      finish(true);
    };
  }, [enabled, view]);
}
