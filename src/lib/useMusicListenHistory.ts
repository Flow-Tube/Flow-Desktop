import { useEffect } from "react";
import { onBeforeProfileSwitch } from "./profiles/beforeSwitch";

import { useLocalMediaStore } from "../store/useLocalMediaStore";
import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { isPrivatePlay, usePrivatePlayStore } from "../store/usePrivatePlayStore";
import { shouldRecordWatchHistory } from "./deepFlow";
import { isNonYoutubeId } from "./titleId";
import { MusicListenTracker } from "./musicListenTracker";
import { recordSongHistory } from "./musicHistory";
import { rememberResumePosition } from "./musicResume";
import { RecapMusicSession } from "./recap/musicSession";

const recapListening = new RecapMusicSession();

/** The one tracker the audio element's events feed. */
export const musicListens = new MusicListenTracker({
  // A library file keeps its own history: as on Android, it teaches MusicBrain nothing and
  // stays out of the shared history that syncs.
  recordListen: (track, listenedSeconds, durationSeconds) => {
    const id = track.videoId ?? track.id;
    if (isNonYoutubeId(id) || isPrivatePlay("music", id)) return;
    void recordSongHistory(track, listenedSeconds, durationSeconds);
    recapListening.note(track, listenedSeconds, durationSeconds);
  },
  recordPosition: (track, positionSeconds, durationSeconds) => {
    const id = track.videoId ?? track.id;
    if (isPrivatePlay("music", id)) return;
    if (!isNonYoutubeId(id)) rememberResumePosition(track, positionSeconds, durationSeconds);
    else if (shouldRecordWatchHistory()) {
      useLocalMediaStore.getState().notePlayback(id, positionSeconds, durationSeconds);
    }
  },
});

/** Closes a song's listen when the player moves on, and saves it when the app closes. */
export function useMusicListenHistory() {
  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const currentId = currentTrack ? (currentTrack.videoId ?? currentTrack.id) : null;

  useEffect(() => {
    musicListens.switchTo(useMusicPlayerStore.getState().currentTrack, Date.now());
  }, [currentId]);

  // Turning incognito off, or playing the same song normally, mustn't save what was heard before.
  useEffect(() => {
    return usePrivatePlayStore.subscribe((state, previous) => {
      const track = useMusicPlayerStore.getState().currentTrack;
      const id = track ? (track.videoId ?? track.id) : null;
      if (id && state.music.ids.includes(id) !== previous.music.ids.includes(id)) musicListens.restart();
    });
  }, []);

  useEffect(() => {
    const flush = () => musicListens.flush();
    window.addEventListener("beforeunload", flush);
    const offSwitch = onBeforeProfileSwitch(flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      offSwitch();
    };
  }, []);
}
