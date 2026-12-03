import { useEffect, type RefObject } from "react";

import { activeTab, useTabsStore } from "../../store/useTabsStore";
import { feedSwipe, newSwipe, swipeCommits, swipeProgress, type Swipe } from "./swipeModel";
import { swipeHistoryDelta, swipeMayNavigate, wheelNaturalScrolling } from "./swipeNav";
import { HAS_TRACKPAD_PHASES, hapticTick, listenTrackpadPhases } from "./trackpadNative";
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
 *
 * On macOS the backend reports when the fingers touch and lift (trackpadNative.ts). Once it has
 * been heard from, that is the lift signal, resting fingers keep a swipe alive, and a wheel
 * gesture with no fingers on the trackpad (a mouse) never navigates. macOS never reads the lift
 * from slowing wheel events, which also fired while the fingers merely slowed down; before the
 * first message there only a pause ends a swipe. Other platforms read the lift from the wheel
 * events themselves.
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
    let nativeHeard = false;
    let fingersDown = false;
    let nativeNaturalScrolling: boolean | null = null;
    /** False while a swipe waits for the backend to say fingers are down. */
    let confirmed = true;
    let drawn = false;
    let ready = false;

    const draw = () => {
      frame = 0;
      if (!swipe || !confirmed) return;
      const progress = swipeProgress(swipe);
      if (progress >= 1 !== ready) {
        ready = progress >= 1;
        hapticTick();
      }
      drawn = true;
      view.current?.update(delta, progress);
    };

    const finish = (abandon = false) => {
      window.clearTimeout(gap);
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (!swipe) return;
      const commits = !abandon && confirmed && swipeCommits(swipe);
      swipe = null;
      gesture.done = true;
      if (drawn) view.current?.end(commits ? "commit" : "cancel");
      drawn = false;
      ready = false;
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
        delta = swipeHistoryDelta(gesture.travel, document.documentElement.dir === "rtl", nativeNaturalScrolling ?? wheelNaturalScrolling(event));
        if (!swipeMayNavigate(event.target, event.deltaX) || !canGo(delta)) {
          gesture.done = true;
          return;
        }
        swipe = newSwipe(gesture.travel, event.timeStamp);
        confirmed = !nativeHeard || fingersDown;
      } else if (swipe && feedSwipe(swipe, wheelPixels(event.deltaX, event.deltaMode), event.timeStamp, !HAS_TRACKPAD_PHASES)) {
        finish();
        return;
      }

      if (!frame) frame = requestAnimationFrame(draw);
      window.clearTimeout(gap);
      if (!nativeHeard || !fingersDown) gap = window.setTimeout(() => finish(), GESTURE_GAP_MS);
    };

    const stopPhases = listenTrackpadPhases(({ phase, naturalScrolling }) => {
      nativeHeard = true;
      if (phase === "began") {
        fingersDown = true;
        nativeNaturalScrolling = naturalScrolling;
        // The wheel events can reach the page before this message does.
        if (swipe && !confirmed) {
          confirmed = true;
          if (!frame) frame = requestAnimationFrame(draw);
        }
        return;
      }
      fingersDown = false;
      finish();
    });

    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      stopPhases();
      finish(true);
    };
  }, [enabled, view]);
}
