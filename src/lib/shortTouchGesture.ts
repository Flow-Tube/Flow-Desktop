import { useEffect, useSyncExternalStore } from "react";

export const SHORT_EDGE_ZONE_RATIO = 0.25;
export const SHORT_HOLD_MENU_MS = 800;
export const SHORT_HOLD_BOOST_MS = 650;
export const SHORT_HOLD_MOVE_CANCEL_PX = 12;
export const SHORT_SPEED_LOCK_DRAG_PX = 64;

export type ShortHoldZone = "edge" | "center";

export function classifyShortHoldZone(relativeX: number, width: number): ShortHoldZone {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(relativeX)) return "center";
  const ratio = relativeX / width;
  return ratio <= SHORT_EDGE_ZONE_RATIO || ratio >= 1 - SHORT_EDGE_ZONE_RATIO ? "edge" : "center";
}

export function didExceedHoldCancelDistance(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > SHORT_HOLD_MOVE_CANCEL_PX;
}

export function didDragDownToLockSpeed(dy: number): boolean {
  return dy >= SHORT_SPEED_LOCK_DRAG_PX;
}

let clearScreenState = false;
let mountedPlayers = 0;
const clearScreenListeners = new Set<() => void>();

function notifyClearScreen() {
  for (const listener of clearScreenListeners) listener();
}

export function getShortsClearScreen(): boolean {
  return clearScreenState;
}

export function setShortsClearScreen(next: boolean): void {
  if (clearScreenState === next) return;
  clearScreenState = next;
  notifyClearScreen();
}

function subscribeClearScreen(listener: () => void): () => void {
  clearScreenListeners.add(listener);
  return () => {
    clearScreenListeners.delete(listener);
  };
}

/** Shared across mounted Shorts slides; resets automatically once leaving /shorts. */
export function useShortsClearScreen(): [boolean, (next: boolean) => void] {
  const clearScreen = useSyncExternalStore(subscribeClearScreen, getShortsClearScreen, getShortsClearScreen);
  useEffect(() => {
    mountedPlayers += 1;
    return () => {
      mountedPlayers = Math.max(0, mountedPlayers - 1);
      if (mountedPlayers === 0 && clearScreenState) {
        clearScreenState = false;
        notifyClearScreen();
      }
    };
  }, []);
  return [clearScreen, setShortsClearScreen];
}
