import { useEffect } from "react";

import { getSettingValue } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { isPrivatePlay } from "../store/usePrivatePlayStore";
import { clearVideoQueueState, saveVideoQueueState } from "./api/videoQueue";
import { isDeepFlowCurrentlyActive } from "./deepFlow";
import { isMissingLaterPages } from "./playlistQueue";
import { onBeforeProfileSwitch } from "./profiles/beforeSwitch";
import { SETTINGS } from "./settings/schema";
import { serializeVideoQueue, videoQueueKey, type VideoQueueSnapshot } from "./videoQueuePersistence";

/** Saves land this long after a change, so a playlist loading its pages writes rarely. */
const SAVE_DELAY_MS = 5_000;

const saves = () =>
  (getSettingValue(SETTINGS.MINI_PLAYER_CONTINUE_WATCHING_ENABLED) !== "false" ||
    getSettingValue(SETTINGS.CONTINUE_WATCHING_ENABLED) !== "false") &&
  !isDeepFlowCurrentlyActive();

function write(state: VideoQueueSnapshot): Promise<void> | undefined {
  const { playlistContext, queue, currentIndex } = state;
  const videoId = queue[currentIndex]?.id;
  if (!videoId || !saves() || queue.some((video) => isPrivatePlay("video", video.id))) return undefined;
  const json = serializeVideoQueue(state, playlistContext !== null && isMissingLaterPages(playlistContext));
  const request = json === null ? clearVideoQueueState(videoId) : saveVideoQueueState(videoQueueKey(state), videoId, json);
  return request.catch((error) => console.warn("Failed to save the video queue", error));
}

/**
 * Keeps the recent video queues saved for Continue watching. Closing the player leaves the saved
 * queue as it was, since the video can still be resumed; playing a video on its own ends its link to one.
 */
export function useVideoQueuePersistence() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const flush = () => {
      if (timer === null) return undefined;
      cancel();
      return write(usePlayerStore.getState());
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") void flush();
    };

    const unsubscribe = usePlayerStore.subscribe((s, prev) => {
      if (!s.currentVideo) {
        // The change that was waiting is only in the state from before the close.
        if (prev.currentVideo && timer !== null) {
          cancel();
          void write(prev);
        }
        return;
      }
      if (
        timer === null &&
        (s.queue !== prev.queue ||
          s.currentIndex !== prev.currentIndex ||
          s.playlistContext !== prev.playlistContext ||
          s.unshuffledQueue !== prev.unshuffledQueue ||
          s.manualQueueIds !== prev.manualQueueIds)
      ) {
        timer = setTimeout(flush, SAVE_DELAY_MS);
      }
    });
    window.addEventListener("beforeunload", flush);
    // iOS WKWebView may suspend or terminate without firing beforeunload, so flush on background too.
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const offSwitch = onBeforeProfileSwitch(flush);

    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      offSwitch();
      cancel();
    };
  }, []);
}
