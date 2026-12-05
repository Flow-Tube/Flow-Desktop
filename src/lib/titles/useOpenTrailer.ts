import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

import { usePlayerStore } from "../../store/usePlayerStore";
import { trailerQueueItem } from "./trailerOrigin";

/** Plays a title's trailer in the YouTube player, kept out of everything the YouTube side learns from. */
export function useOpenTrailer() {
  const navigate = useNavigate();
  return useCallback(
    (trailer: { key: string; name: string }, titleName: string) => {
      usePlayerStore.getState().setQueue([trailerQueueItem(trailer.key, trailer.name || titleName)], 0);
      navigate(`/watch/${trailer.key}`);
    },
    [navigate],
  );
}
