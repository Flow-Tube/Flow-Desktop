import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { isNativeGlassEnabled } from "./nativeGlass";
import { GLASS_EVENT } from "./nativePlayerGlass";

export type NetworkKind = "none" | "wifi" | "cellular";

const KINDS: readonly NetworkKind[] = ["none", "wifi", "cellular"];

let kind: NetworkKind = "wifi";
const listeners = new Set<() => void>();

function setKind(value: number | undefined) {
  const next = KINDS[value ?? -1];
  if (!next || next === kind) return;
  kind = next;
  listeners.forEach((listener) => listener());
}

/** Whether the phone is on mobile data now. Always false off iOS. */
export function isOnMobileData(): boolean {
  return kind === "cellular";
}

/** Whether the phone is on Wi-Fi now. Always true off iOS. */
export function isOnWifi(): boolean {
  return kind === "wifi";
}

export function onNetworkChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIsOnMobileData(): boolean {
  return useSyncExternalStore(onNetworkChange, isOnMobileData);
}

if (isNativeGlassEnabled()) {
  void listen<{ type: string; kind?: number }>(GLASS_EVENT, ({ payload }) => {
    if (payload.type === "network") setKind(payload.kind);
  });
  void invoke<number>("ios_network_kind").then(setKind, () => {});
}
