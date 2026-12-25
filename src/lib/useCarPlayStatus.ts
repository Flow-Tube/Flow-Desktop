import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface CarPlayStatus {
  connected: boolean;
  /** Whether this copy of the app still has its widgets; sideloading tools can remove them. */
  hasWidgets: boolean;
  /** Whether the widgets can read what the app writes for them. */
  sharesWithWidgets: boolean;
}

export const readCarPlayStatus = () => invoke<CarPlayStatus>("ios_carplay_status");

/** Null until iOS has answered. Asked again whenever the app comes back, such as from the iPhone's settings. */
export function useCarPlayStatus(): CarPlayStatus | null {
  const [status, setStatus] = useState<CarPlayStatus | null>(null);
  useEffect(() => {
    let current = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void readCarPlayStatus().then((next) => current && setStatus(next), () => {});
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  return status;
}
