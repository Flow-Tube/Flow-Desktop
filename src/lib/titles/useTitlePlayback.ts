import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";

import type { OpenedStream } from "../api/mediaExt";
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

/** A stream that hasn't shown a frame by then counts as failed, so the next one can be tried. */
const START_TIMEOUT_MS = 25_000;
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
      ...side.map((el, i) => ({ id: `x${i}`, label: el.label, lang: el.srclang || null, forced: el.dataset.forced === "true" })),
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
  const engineRef = useRef<Engine | null>(null);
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
      window.clearTimeout(watchdog);
      const now = readTracks(video, engine);
      const audioLang = languages.heard ?? now.audio.find((t) => t.id === now.audioId)?.lang ?? stream.audioLangs[0] ?? null;
      const markedDefault = stream.subtitles.findIndex((s) => s.default);
      setSubtitle(pickSubtitle(audioLang, now.subtitles, languages.subtitles, markedDefault >= 0 ? `x${markedDefault}` : null));
    };
    const watchdog = window.setTimeout(() => fail("network", "no picture after 25 s"), START_TIMEOUT_MS);
    const onMediaError = () => {
      const code = video.error?.code;
      const decode = code === MediaError.MEDIA_ERR_DECODE || code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED;
      fail(decode ? "decode" : "network", `media error ${code ?? "?"} ${video.error?.message ?? ""}`.trim());
    };
    video.addEventListener("loadeddata", chooseSubtitles, { once: true });
    // hls.js and dash.js report their own failures; a plain file reports through the element.
    if (stream.kind === "mp4") video.addEventListener("error", onMediaError);
    return () => {
      window.clearTimeout(watchdog);
      followed.stop();
      video.removeEventListener("loadeddata", chooseSubtitles);
      video.removeEventListener("error", onMediaError);
      engineRef.current = null;
      engine.detach();
    };
    // The start position and languages are read once per attempt, so they are not dependencies.
  }, [video, stream, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { error, retry, tracks, setAudio, setSubtitle, qualities, setQuality, position };
}
