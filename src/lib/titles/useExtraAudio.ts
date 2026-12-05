import { useEffect, useRef } from "react";

import { decideExternalAudioSync } from "../externalAudioSync";
import { nextLead, wantsFineRealign } from "./extraAudioSync";

const SYNC_EVERY_MS = 250;

/**
 * Plays an extra audio track (G29) in a second audio element kept on the video's clock. Play,
 * pause, seek and speed follow the video, and drift is handled under the YouTube player's rules
 * (`externalAudioSync.ts`): at most one correction per 1.2 s, and audio ahead of a stuck video is
 * held, not rewound. The rate is written only when the video's speed changes: each write makes the
 * element pause briefly (on macOS as on WebKitGTK), and trimming it to close drift kept the track
 * permanently behind, so a speed change (as holding the video does twice) lines the track up again
 * instead. A jump lands ahead by what the last one took to start playing, so it ends level with the
 * video. Returns whether a track is playing.
 */
export function useExtraAudio(video: HTMLVideoElement | null, src: string | null, sound: { volume: number; muted: boolean }): boolean {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!video || !src) return;
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = src;
    audioRef.current = audio;
    let held = false;
    let lastRealign = 0;
    // Seconds a jump takes before the track plays again, learned from each one.
    let lead = 0;
    let measureAt: number | null = null;
    let sample: { time: number; at: number } | null = null;

    const applyRate = () => {
      if (Math.abs(audio.playbackRate - video.playbackRate) > 0.001) audio.playbackRate = video.playbackRate;
    };
    const play = () => {
      if (!held && !video.paused && !video.ended) void audio.play().catch(() => undefined);
    };
    const realign = () => {
      lastRealign = performance.now();
      measureAt = lastRealign + 1500;
      try {
        audio.currentTime = video.currentTime + (video.paused ? 0 : lead * video.playbackRate);
      } catch {
        // Not seekable yet; the next tick tries again.
      }
    };
    const hard = () => {
      held = false;
      realign();
      applyRate();
      play();
    };
    const advancing = () => {
      const now = performance.now();
      if (!sample || now - sample.at < 400) {
        if (!sample) sample = { time: video.currentTime, at: now };
        return sample.time === video.currentTime ? true : video.currentTime > sample.time;
      }
      const expected = ((now - sample.at) / 1000) * video.playbackRate;
      const moved = video.currentTime - sample.time;
      sample = { time: video.currentTime, at: now };
      return moved > expected * 0.5;
    };
    const tick = () => {
      if (video.paused || video.ended) {
        if (!audio.paused) audio.pause();
        return;
      }
      const drift = audio.currentTime - video.currentTime;
      const now = performance.now();
      if (measureAt !== null && now >= measureAt && !audio.seeking && !audio.paused) {
        lead = nextLead(lead, drift);
        measureAt = null;
      }
      const action = decideExternalAudioSync({
        drift,
        held,
        videoAdvancing: advancing(),
        videoStarved: video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
        audioSeeking: audio.seeking,
        audioReadyState: audio.readyState,
        msSinceLastRealign: now - lastRealign,
      });
      switch (action) {
        case "steady":
          if (measureAt === null && wantsFineRealign(drift, now - lastRealign)) realign();
          applyRate();
          if (audio.paused) play();
          return;
        case "hold":
          held = true;
          audio.pause();
          return;
        case "resume":
          held = false;
          applyRate();
          play();
          return;
        case "realign":
          realign();
          applyRate();
          play();
          return;
        case "wait":
          return;
      }
    };
    const onPause = () => audio.pause();
    video.addEventListener("play", play);
    video.addEventListener("playing", play);
    video.addEventListener("pause", onPause);
    video.addEventListener("seeked", hard);
    video.addEventListener("ratechange", hard);
    hard();
    const timer = window.setInterval(tick, SYNC_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("play", play);
      video.removeEventListener("playing", play);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("seeked", hard);
      video.removeEventListener("ratechange", hard);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, [video, src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = sound.volume;
    audio.muted = sound.muted;
  }, [sound.volume, sound.muted, video, src]);

  return video !== null && src !== null;
}
