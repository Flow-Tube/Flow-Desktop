import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

import { useMusicPlayerStore } from "../store/useMusicPlayerStore";
import { musicAudioEngine } from "./audio/musicAudioEngine";
import { IS_MOBILE_RUNTIME } from "./platform";
import { upgradeMusicImageUrl } from "./thumbnails";
import { mediaControlLyricLine } from "./lyrics/useMediaControlLyrics";
import { mediaLyricArtist } from "./lyrics/sessionTimeline";
import {
  claimMediaSession,
  refreshMediaSession,
  registerMediaSessionClient,
  syncMediaPlaybackState,
} from "./mediaSessionArbiter";

/** How far the OS seek-forward and seek-back keys move when they name no offset. */
const SEEK_STEP_SECONDS = 10;

interface MusicSessionActionsDeps {
  play: () => void;
  pause: () => void;
  previous: () => void;
  next: () => void;
  seek: (seconds: number) => void;
  seekBy: (seconds: number) => void;
}

/**
 * Builds the MediaSession action map for music playback.
 * On mobile (iOS), omit `seekforward`/`seekbackward` so the Lock Screen and Control Center
 * show Previous/Next Track buttons for queues and radio stations instead of -10s/+10s skip.
 */
export function buildMusicMediaActions(
  deps: MusicSessionActionsDeps,
  isMobile = IS_MOBILE_RUNTIME,
): Partial<Record<MediaSessionAction, MediaSessionActionHandler>> {
  const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
    play: () => deps.play(),
    pause: () => deps.pause(),
    stop: () => deps.pause(),
    previoustrack: () => deps.previous(),
    nexttrack: () => deps.next(),
    seekto: (details) => {
      if (typeof details.seekTime === "number") deps.seek(details.seekTime);
    },
  };
  if (!isMobile) {
    actions.seekforward = (details) => deps.seekBy(details.seekOffset ?? SEEK_STEP_SECONDS);
    actions.seekbackward = (details) => deps.seekBy(-(details.seekOffset ?? SEEK_STEP_SECONDS));
  }
  return actions;
}

/** Publishes the playing song to the OS media controls through the shared arbiter. */
export function useMusicMediaSession() {
  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const isPlaying = useMusicPlayerStore((s) => s.isPlaying);
  const hasTrack = currentTrack !== null;

  useEffect(() => {
    if (!hasTrack) return;
    const store = useMusicPlayerStore.getState;
    const seekBy = (seconds: number) => store().seek(Math.max(0, musicAudioEngine.getCurrentTime() + seconds));
    return registerMediaSessionClient("music", {
      metadata: () => {
        const track = store().currentTrack;
        if (!track) return null;
        const artwork = upgradeMusicImageUrl(track.thumbnail, 512);
        const artist = track.artists.map((a) => a.name).join(", ");
        const line = mediaControlLyricLine();
        return {
          // As on Android, the line takes the title and the song's name moves to the artist line.
          title: line ?? track.title,
          artist: line ? mediaLyricArtist(track.title, artist) : artist,
          album: track.album?.name ?? "",
          artwork: artwork ? [{ src: artwork, sizes: "512x512", type: "image/jpeg" }] : [],
        };
      },
      isPlaying: () => {
        if (store().isPlaying) return true;
        const el = musicAudioEngine.getActiveElement();
        return Boolean(el && !el.paused && !el.ended && store().loadingStreamId === null);
      },
      position: () => ({
        position: musicAudioEngine.getCurrentTime(),
        duration: store().duration,
        playbackRate: musicAudioEngine.getSpeed() || 1,
      }),
      actions: buildMusicMediaActions({
        play: () => store().play(),
        pause: () => store().pause(),
        previous: () => store().previous(),
        next: () => store().next(),
        seek: (seconds) => store().seek(seconds),
        seekBy,
      }),
      pause: () => store().pause(),
    });
  }, [hasTrack]);

  useEffect(() => {
    refreshMediaSession("music");
  }, [currentTrack]);

  useEffect(() => {
    if (!hasTrack) return;
    if (isPlaying) {
      if (IS_MOBILE_RUNTIME) void invoke("native_player_yield_remote").catch(() => {});
      claimMediaSession("music");
    } else {
      refreshMediaSession("music");
    }
  }, [hasTrack, isPlaying]);

  useEffect(() => {
    if (!hasTrack || typeof document === "undefined") return;
    const onVisibilityChange = () => {
      const store = useMusicPlayerStore.getState();
      const el = musicAudioEngine.getActiveElement();
      if (el && !el.paused && !el.ended && store.loadingStreamId === null && !store.isPlaying) {
        store._reflectPlaying(true);
      }
      syncMediaPlaybackState("music", true);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [hasTrack]);
}
