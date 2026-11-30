import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

import { usePlayerStore } from "../../store/usePlayerStore";

/** Plays a title's trailer in the YouTube player, like any video the viewer picks. */
export function useOpenTrailer() {
  const navigate = useNavigate();
  return useCallback(
    (trailer: { key: string; name: string }, titleName: string) => {
      usePlayerStore.getState().setQueue([{ id: trailer.key, title: trailer.name || titleName, channelName: "" }], 0);
      navigate(`/watch/${trailer.key}`);
    },
    [navigate],
  );
}
