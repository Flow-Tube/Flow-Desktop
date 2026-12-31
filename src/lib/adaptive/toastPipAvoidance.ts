import { useLayoutEffect, useState, type RefObject } from "react";
import { BOTTOM_INSET_VAR } from "../bottomChrome";
import { usePlayerStore } from "../../store/usePlayerStore";

const PLAYER_FRAME_SELECTOR = "[data-flow-player-frame]";
const DEFAULT_TOAST_HEIGHT_PX = 72;
const PIP_TOAST_GAP_PX = 12;
const TOP_CLEARANCE_PX = 8;

export interface RectBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ToastPipAvoidanceInput {
  viewportHeight: number;
  baseBottom: number;
  toastHeight: number;
  toastLeft: number;
  toastRight: number;
  pipRect: RectBox | null;
  topBarHeight?: number;
  gap?: number;
}

/**
 * Returns the CSS `bottom` offset (in px) needed for a toast to clear a floating video PiP frame,
 * or `null` when the toast at `baseBottom` does not overlap the floating player (for instance
 * when PiP is parked in a top corner or horizontally clear on a wide screen).
 */
export function computeToastBottomForPip({
  viewportHeight,
  baseBottom,
  toastHeight,
  toastLeft,
  toastRight,
  pipRect,
  topBarHeight = 0,
  gap = PIP_TOAST_GAP_PX,
}: ToastPipAvoidanceInput): number | null {
  if (!pipRect || pipRect.width <= 0 || pipRect.height <= 0 || viewportHeight <= 0) {
    return null;
  }

  // No horizontal overlap (e.g. wide tablet/desktop where PiP is bottom-left and toast is bottom-right).
  if (toastLeft >= pipRect.right || toastRight <= pipRect.left) {
    return null;
  }

  const effectiveToastHeight = Math.max(1, toastHeight);
  const toastRestingBottom = viewportHeight - baseBottom;
  const toastRestingTop = toastRestingBottom - effectiveToastHeight;

  // PiP is comfortably above the toast's resting band (top corner) or below the viewport.
  if (pipRect.bottom <= toastRestingTop - gap || pipRect.top >= toastRestingBottom) {
    return null;
  }

  const neededBottom = Math.ceil(viewportHeight - pipRect.top + gap);
  const maxBottom = Math.max(
    baseBottom,
    Math.floor(viewportHeight - topBarHeight - effectiveToastHeight - TOP_CLEARANCE_PX),
  );
  return Math.min(maxBottom, Math.max(baseBottom, neededBottom));
}

function readCssPx(name: string): number {
  if (typeof document === "undefined") return 0;
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
}

/** Mirrors `ToastHost`'s `ABOVE_BARS` resting bottom offset in CSS pixels. */
export function readToastBaseBottomPx(): number {
  const tabBar = readCssPx("--ios-tabbar-height");
  const miniPlayer = readCssPx("--ios-mini-player-height");
  const bottomInset = readCssPx(BOTTOM_INSET_VAR);
  const safeBottom = readCssPx("--ios-safe-bottom");
  const highest = Math.max(12, tabBar, miniPlayer, bottomInset, safeBottom);
  return highest + 12;
}

function measureToastBottomForPip(container: HTMLDivElement | null): number | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const frame = document.querySelector<HTMLElement>(PLAYER_FRAME_SELECTOR);
  if (!frame) return null;
  const pipRect = frame.getBoundingClientRect();
  if (pipRect.width <= 0 || pipRect.height <= 0) return null;

  const baseBottom = readToastBaseBottomPx();
  const topBarHeight = readCssPx("--ios-topbar-height");
  const hostRect = container?.getBoundingClientRect();
  const toastChild = container?.firstElementChild as HTMLElement | null;
  const childHeight = toastChild?.getBoundingClientRect().height ?? 0;
  const toastHeight = childHeight > 0 ? childHeight : DEFAULT_TOAST_HEIGHT_PX;
  const toastLeft = hostRect && hostRect.width > 0 ? hostRect.left : 16;
  const toastRight = hostRect && hostRect.width > 0 ? hostRect.right : Math.max(16, window.innerWidth - 16);

  return computeToastBottomForPip({
    viewportHeight: window.innerHeight,
    baseBottom,
    toastHeight,
    toastLeft,
    toastRight,
    pipRect,
    topBarHeight,
  });
}

/**
 * Tracks the floating video PiP frame while a toast is visible so the toast rises cleanly above
 * the floating video whenever they would overlap (including while dragging, settling, resizing,
 * or sliding with the bottom bar). Idle when no toast or PiP is active.
 */
export function useToastPipBottom(
  active: boolean,
  containerRef: RefObject<HTMLDivElement | null>,
): number | null {
  const isPipVisible = usePlayerStore((s) => s.videoPlayerMode === "pip" && !s.isVideoFullscreen);
  const [bottomPx, setBottomPx] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!active || !isPipVisible) {
      setBottomPx(null);
      return;
    }

    let rafId = 0;
    const sync = () => {
      const next = measureToastBottomForPip(containerRef.current);
      setBottomPx((prev) => (prev === next ? prev : next));
    };

    sync();

    const tick = () => {
      sync();
      rafId = window.requestAnimationFrame(tick);
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [active, isPipVisible, containerRef]);

  return active && isPipVisible ? bottomPx : null;
}
