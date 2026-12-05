import { useSyncExternalStore } from "react";
import { onVideoEqAvailabilityChange, videoEqAvailable } from "./mediaEqEngine";

/** Whether video audio can go through WebAudio here (the equalizer and Volume boost), kept current. */
export function useVideoEqAvailable(): boolean {
  return useSyncExternalStore(onVideoEqAvailabilityChange, videoEqAvailable);
}
