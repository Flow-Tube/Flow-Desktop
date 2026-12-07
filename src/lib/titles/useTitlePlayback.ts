import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";

import { streamProgress, type OpenedStream } from "../api/mediaExt";
import {
  attachDash,
  attachFile,
  attachHls,
  type Engine,
  type Fail,
  type QualityList,
  type TitlePlaybackError,
  type TrackOption,
} from "./titleEngines";
import { followPosition, startPosition, type PlaybackPosition } from "./playbackPosition";
import { judgeStart } from "./startWatch";
import { pickSubtitle } from "./titleTracks";

export type { QualityList, QualityOption, TitlePlaybackError, TrackOption } from "./titleEngines";

/** A failure and what the player said about it, for the log. */
export interface TitlePlaybackFailure {
  kind: TitlePlaybackError;
  detail: string;
}

/** The audio and subtitle tracks the viewer can pick, from the stream and beside it. */
export interface TitleTracks {
  audio: TrackOption[];
  audioId: string | null;
  subtitles: TrackOption[];
  /** `null` is subtitles off. */
  subtitleId: string | null;
}

/** A start taking long enough to say so: bytes in so far and the sizes declared, when counted. */
export interface SlowStart {
  received: number | null;
  expected: number | null;
}

const START_POLL_MS = 1_000;
const NO_TRACKS: TitleTracks = { audio: [], audioId: null, subtitles: [], subtitleId: null };
const NO_QUALITIES: QualityList = { options: [], selected: "auto", playing: null };

/** Subtitle files the source returned beside the stream, as `<track>` elements of the video. */
function sideTracks(video: HTMLVideoElement): HTMLTrackElement[] {
  return Array.from(video.querySelectorAll("track"));
}

function readTracks(video: HTMLVideoElement, engine: Engine): TitleTracks {
  const audio = engine.audio();
  const inStream = engine.subtitles();
  const side = sideTracks(video);
  const showing = side.findIndex((el) => el.track.mode === "showing");
  return {
    audio: audio.options,
    audioId: audio.current,
    subtitles: [
      ...inStream.options,
      ...side.map((el, i) => ({ id: `x${i}`, label: el.label, lang: el.srclang || null, forced: el.dataset.forced === "true", file: el.dataset.file || undefined })),
    ],
    subtitleId: inStream.current ?? (showing >= 0 ? `x${showing}` : null),
  };
}

interface Preferences {
  /** The audio to pick when the stream has several. */
  audio: string | null;
  /** The viewer's language, for subtitles under foreign audio. */
  subtitles: string | null;
  /** The viewer's Movies & TV quality, which Auto stays under. */
  maxHeight: number;
  /** The language heard when an extra audio track plays instead of the stream's own. */
  heard?: string | null;
}

/**
 * Plays a source's stream in `video` through the `/mext/` route, with its own retry policy, and
 * lists and switches its audio and subtitle tracks. Subtitles start in the viewer's language when
 * the audio isn't, and forced ones in the audio's language otherwise.
 */
export function useTitlePlayback(video: HTMLVideoElement | null, stream: OpenedStream, startAtSec: number, languages: Preferences) {
  const [error, setError] = useState<TitlePlaybackFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tracks, setTracks] = useState<TitleTracks>(NO_TRACKS);
  const [qualities, setQualities] = useState<QualityList>(NO_QUALITIES);
  const [slow, setSlow] = useState<SlowStart | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const failRef = useRef<Fail | null>(null);
  const position = useRef<PlaybackPosition>(startPosition(startAtSec));

  const setSubtitle = useCallback(
    (id: string | null) => {
      const engine = engineRef.current;
      if (!video || !engine) return;
      const side = id?.startsWith("x") ? Number(id.slice(1)) : -1;
      sideTracks(video).forEach((el, i) => {
        el.track.mode = i === side ? "showing" : "disabled";
      });
      engine.setSubtitle(id && !id.startsWith("x") ? id : null);
      setTracks(readTracks(video, engine));
    },
    [video],
  );

  const setAudio = useCallback((id: string) => {
    engineRef.current?.setAudio(id);
  }, []);

  const setQuality = useCallback((id: string) => {
    engineRef.current?.setQuality(id);
  }, []);

  useEffect(() => {
    if (!video) return;
    setError(null);
    setSlow(null);
    setTracks(NO_TRACKS);
    setQualities(NO_QUALITIES);
    // A retry resumes where the viewer was, which is the start until playback got there.
    const startAt = attempt > 0 ? position.current.sec : startAtSec;
    const followed = followPosition(video, startAt);
    position.current = followed.position;
    let failed = false;
    const fail: Fail = (kind, detail) => {
      if (failed) return;
      failed = true;
      setError({ kind, detail });
    };
    failRef.current = fail;
    const changed = () => {
      const engine = engineRef.current;
      if (!engine) return;
      setTracks(readTracks(video, engine));
      setQualities(engine.qualities());
    };
    const options = { startAt, audioLang: languages.audio, maxHeight: languages.maxHeight, fail, changed };
    const engine =
      stream.kind === "hls" && Hls.isSupported()
        ? attachHls(video, stream, options)
        : stream.kind === "dash"
          ? attachDash(video, stream, options)
          : attachFile(video, stream, options);
    engineRef.current = engine;

    // Subtitles are chosen once, when the first frame shows and every track is known.
    const chooseSubtitles = () => {
      window.clearInterval(watchdog);
      setSlow(null);
      const now = readTracks(video, engine);
      const audioLang = languages.heard ?? now.audio.find((t) => t.id === now.audioId)?.lang ?? stream.audioLangs[0] ?? null;
      const markedDefault = stream.subtitles.findIndex((s) => s.default);
      setSubtitle(pickSubtitle(audioLang, now.subtitles, languages.subtitles, markedDefault >= 0 ? `x${markedDefault}` : null));
    };
    // A slow stream is given time while its data keeps arriving (`startWatch.ts`).
    const attached = performance.now();
    let lastReceived = -1;
    let lastDataAt = attached;
    const watch = async () => {
      const progress = await streamProgress(stream.token).catch(() => null);
      if (failed || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const now = performance.now();
      if (progress && progress.received > lastReceived) {
        lastReceived = progress.received;
        lastDataAt = now;
      }
      const judged = judgeStart({ elapsedMs: now - attached, idleMs: progress ? now - lastDataAt : null });
      if (judged.verdict === "fail") fail("network", judged.detail);
      else if (judged.verdict === "slow") setSlow({ received: progress?.received ?? null, expected: progress?.expected || null });
    };
    const watchdog = window.setInterval(() => void watch(), START_POLL_MS);
    const onMediaError = () => {
      const code = video.error?.code;
      const decode = code === MediaError.MEDIA_ERR_DECODE || code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED;
      fail(decode ? "decode" : "network", `media error ${code ?? "?"} ${video.error?.message ?? ""}`.trim());
    };
    video.addEventListener("loadeddata", chooseSubtitles, { once: true });
    // Files the viewer adds or removes while it plays come and go as track elements.
    video.textTracks.addEventListener("addtrack", changed);
    video.textTracks.addEventListener("removetrack", changed);
    // hls.js and dash.js report their own failures; a plain file reports through the element.
    if (stream.kind === "mp4") video.addEventListener("error", onMediaError);
    return () => {
      window.clearInterval(watchdog);
      failRef.current = null;
      followed.stop();
      video.removeEventListener("loadeddata", chooseSubtitles);
      video.textTracks.removeEventListener("addtrack", changed);
      video.textTracks.removeEventListener("removetrack", changed);
      video.removeEventListener("error", onMediaError);
      engineRef.current = null;
      engine.detach();
    };
    // The start position and languages are read once per attempt, so they are not dependencies.
  }, [video, stream, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // The viewer moves on from a slow start; the player falls back as it does for a failure.
  const giveUp = useCallback(() => failRef.current?.("network", "the viewer moved on from a slow start"), []);
  return { error, retry, giveUp, slow, tracks, setAudio, setSubtitle, qualities, setQuality, position };
}
