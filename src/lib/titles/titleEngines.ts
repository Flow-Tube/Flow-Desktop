import Hls from "hls.js";
import * as dashjs from "dashjs";

import type { OpenedStream } from "../api/mediaExt";
import { HLS_WORKER } from "../hlsWorker";
import { hlsProxyPrefix, throughProxy } from "../hlsProxyLoader";
import { knownBandwidth, rememberBandwidth, startLevelFor } from "./bandwidth";
import { trackFor } from "./mediaLanguage";
import { titleHlsLoader } from "./titleHlsLoader";

/** Why a Movies & TV stream stopped: the source stopped answering, or the device can't decode it. */
export type TitlePlaybackError = "network" | "decode";
export type Fail = (kind: TitlePlaybackError, detail: string) => void;

/** An audio or subtitle track the viewer can pick. */
export interface TrackOption {
  id: string;
  label: string;
  lang: string | null;
  forced: boolean;
  /** A file the viewer added, by its path on this computer. */
  file?: string;
}

export interface TrackList {
  options: TrackOption[];
  current: string | null;
}

/** A picture quality the stream offers. */
export interface QualityOption {
  id: string;
  height: number | null;
  bitrate: number | null;
}

export interface QualityList {
  /** Tallest first. */
  options: QualityOption[];
  /** `auto`, or the id of the level the viewer picked. */
  selected: string;
  /** The level playing now, for "Auto (720p)". */
  playing: string | null;
}

/** The levels a stream offers, tallest first; the same height at a higher bitrate first. */
function sortQualities(options: QualityOption[]): QualityOption[] {
  return [...options].sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0));
}

/** The tallest level no taller than the viewer's quality setting, or the shortest when all are. */
export function levelForCap(heights: Array<number | null | undefined>, maxHeight: number): number {
  let best = -1;
  heights.forEach((height, index) => {
    const h = height ?? 0;
    if (h <= maxHeight && (best < 0 || h > (heights[best] ?? 0))) best = index;
  });
  if (best >= 0) return best;
  return heights.reduce<number>((low, height, index) => ((height ?? 0) < (heights[low] ?? 0) ? index : low), 0);
}

/** One way of playing a stream (hls.js, dash.js or a plain file), with the tracks inside it. */
export interface Engine {
  detach(): void;
  audio(): TrackList;
  setAudio(id: string): void;
  /** Subtitle tracks in the stream's own playlist; files added beside it are the hook's. */
  subtitles(): TrackList;
  setSubtitle(id: string | null): void;
  qualities(): QualityList;
  setQuality(id: string): void;
}

export interface EngineOptions {
  startAt: number;
  audioLang: string | null;
  /** The viewer's Movies & TV quality: Auto starts at, and stays under, the tallest level within it. */
  maxHeight: number;
  fail: Fail;
  /** The tracks changed: new ones listed, or another picked. */
  changed: () => void;
}

const NETWORK_RETRIES = 3;
const DECODE_RETRIES = 1;
const NO_TRACKS: TrackList = { options: [], current: null };
const NO_QUALITIES: QualityList = { options: [], selected: "auto", playing: null };

const isForced = (lang: string | undefined, name: string | undefined, flag?: boolean) =>
  Boolean(flag) || /forced/i.test(`${lang ?? ""} ${name ?? ""}`);

export function attachHls(video: HTMLVideoElement, stream: OpenedStream, { startAt, audioLang, maxHeight, fail, changed }: EngineOptions): Engine {
  const measured = knownBandwidth();
  const hls = new Hls({
    ...HLS_WORKER,
    startPosition: startAt > 0 ? startAt : -1,
    loader: titleHlsLoader(stream.url) as typeof Hls.DefaultConfig.loader,
    ...(measured ? { abrEwmaDefaultEstimate: measured } : {}),
  });
  let networkTries = 0;
  let decodeTries = 0;
  let fragments = 0;
  hls.on(Hls.Events.FRAG_LOADED, () => {
    networkTries = 0;
    fragments += 1;
  });
  // hls.js starts on the playlist's default audio, often an English dub.
  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    const index = trackFor(hls.audioTracks, audioLang);
    if (index >= 0 && index !== hls.audioTrack) hls.audioTrack = index;
    if (hls.levels.length > 1) {
      hls.autoLevelCapping = levelForCap(hls.levels.map((level) => level.height), maxHeight);
      // Starting at the cap on a slow link shows no picture before the start watchdog gives up.
      const start = startLevelFor(hls.levels, maxHeight, measured);
      if (start >= 0) hls.startLevel = start;
    }
    changed();
  });
  for (const event of [Hls.Events.AUDIO_TRACKS_UPDATED, Hls.Events.AUDIO_TRACK_SWITCHED, Hls.Events.SUBTITLE_TRACKS_UPDATED, Hls.Events.SUBTITLE_TRACK_SWITCH, Hls.Events.LEVEL_SWITCHED]) {
    hls.on(event, changed);
  }
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (!data.fatal) return;
    const status = (data.response as { code?: number } | undefined)?.code ?? 0;
    // A refusal (403 and friends) won't change on a retry, and hosts ban clients that keep asking.
    const refused = status >= 400 && status < 500;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !refused && networkTries < NETWORK_RETRIES) {
      networkTries += 1;
      hls.startLoad();
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && decodeTries < DECODE_RETRIES) {
      decodeTries += 1;
      hls.recoverMediaError();
    } else {
      hls.destroy();
      const code = status || null;
      // An internal exception is a throw inside hls.js or one of its event handlers; say which.
      const thrown = data.error ? ` ${data.event ?? ""} ${data.error.message}`.trimEnd() : "";
      fail(data.type === Hls.ErrorTypes.MEDIA_ERROR ? "decode" : "network", `hls ${data.details}${code ? ` ${code}` : ""}${thrown}`);
    }
  });
  hls.subtitleDisplay = false;
  hls.loadSource(stream.url);
  hls.attachMedia(video);
  return {
    detach: () => {
      // A couple of segments make a reading worth keeping; the playlist alone says little.
      if (fragments >= 2) rememberBandwidth(hls.bandwidthEstimate);
      hls.destroy();
    },
    audio: () => ({
      options: hls.audioTracks.map((t, i) => ({ id: `a${i}`, label: t.name || t.lang || "", lang: t.lang ?? null, forced: false })),
      current: hls.audioTrack >= 0 ? `a${hls.audioTrack}` : null,
    }),
    setAudio: (id) => {
      hls.audioTrack = Number(id.slice(1));
    },
    subtitles: () => ({
      options: hls.subtitleTracks.map((t, i) => ({ id: `s${i}`, label: t.name || t.lang || "", lang: t.lang ?? null, forced: isForced(t.lang, t.name, t.forced) })),
      current: hls.subtitleDisplay && hls.subtitleTrack >= 0 ? `s${hls.subtitleTrack}` : null,
    }),
    setSubtitle: (id) => {
      hls.subtitleTrack = id ? Number(id.slice(1)) : -1;
      hls.subtitleDisplay = id !== null;
      changed();
    },
    qualities: () => ({
      options: sortQualities(hls.levels.map((level, i) => ({ id: `q${i}`, height: level.height || null, bitrate: level.bitrate || null }))),
      selected: hls.manualLevel >= 0 ? `q${hls.manualLevel}` : "auto",
      playing: hls.currentLevel >= 0 ? `q${hls.currentLevel}` : null,
    }),
    setQuality: (id) => {
      // A picked level replaces what is buffered at once; Auto goes back to adapting under the cap.
      hls.currentLevel = id === "auto" ? -1 : Number(id.slice(1));
      changed();
    },
  };
}

type DashTrack = { lang?: string | null; labels?: Array<{ text?: string }> };
type DashRepresentation = { id: string; height?: number; bandwidth?: number };
type DashPlayer = {
  getRepresentationsByType?: (type: string) => DashRepresentation[];
  getCurrentRepresentationForType?: (type: string) => DashRepresentation | null;
  setRepresentationForTypeById?: (type: string, id: string, forceReplace?: boolean) => void;
  initialize: (element: HTMLMediaElement, source: string, autoPlay: boolean, startTime?: number) => void;
  destroy: () => void;
  on: (type: string, listener: (event: unknown) => void) => void;
  getTracksFor?: (type: string) => DashTrack[];
  getCurrentTrackFor?: (type: string) => DashTrack | null;
  setCurrentTrack?: (track: unknown) => void;
  updateSettings: (settings: unknown) => void;
  /** Kilobits per second. */
  getAverageThroughput?: (type: string) => number;
  addRequestInterceptor?: (interceptor: (request: { url: string }) => Promise<{ url: string }>) => void;
};

export function attachDash(video: HTMLVideoElement, stream: OpenedStream, { startAt, audioLang, maxHeight, fail, changed }: EngineOptions): Engine {
  const prefix = hlsProxyPrefix(stream.url);
  const player = dashjs.MediaPlayer().create() as unknown as DashPlayer;
  const measured = knownBandwidth();
  // dash.js 5 dropped RequestModifier; only an interceptor can send segments through the session.
  player.addRequestInterceptor?.((request) => {
    request.url = throughProxy(request.url, prefix);
    return Promise.resolve(request);
  });
  player.updateSettings({
    streaming: {
      // dash.js otherwise keeps these in localStorage, which every profile shares.
      lastBitrateCachingInfo: { enabled: false },
      lastMediaSettingsCachingInfo: { enabled: false },
      abr: {
        limitBitrateByPortal: false,
        // Kilobits per second, with the same headroom HLS starts with.
        ...(measured ? { initialBitrate: { video: Math.round((measured * 0.7) / 1000) } } : {}),
      },
      // Some hosts cut segments at keyframes inside fixed declared durations (VidLink HEVC);
      // without jumping the gaps playback stalls after a seek.
      gaps: { jumpGaps: true, jumpLargeGaps: true, smallGapLimit: 3 },
      // One retry: the proxy already tried the stream's fallback addresses, and refused segments
      // asked for again get clients banned.
      retryAttempts: { MediaSegment: 1, InitializationSegment: 1 },
    },
  });
  player.on(dashjs.MediaPlayer.events.ERROR, (event) => {
    const error = (event as { error?: { code?: number; message?: string } }).error;
    fail("network", `dash ${error?.code ?? ""} ${error?.message ?? ""}`.trim());
  });
  player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
    const tracks = player.getTracksFor?.("audio") ?? [];
    const index = trackFor(tracks, audioLang);
    if (index >= 0) player.setCurrentTrack?.(tracks[index]);
    changed();
  });
  player.on(dashjs.MediaPlayer.events.TRACK_CHANGE_RENDERED, changed);
  player.on(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED, changed);
  let picked: string | null = null;
  const setAuto = (auto: boolean) =>
    player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: auto } } } });
  const representations = () => player.getRepresentationsByType?.("video") ?? [];
  // Auto stays under the viewer's quality by capping the bitrate at the tallest level within it.
  player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
    const reps = representations();
    if (reps.length < 2) return;
    const capped = reps[levelForCap(reps.map((r) => r.height), maxHeight)];
    if (capped?.bandwidth) player.updateSettings({ streaming: { abr: { maxBitrate: { video: Math.ceil(capped.bandwidth / 1000) } } } });
  });
  player.initialize(video, stream.url, true, startAt > 0 ? startAt : undefined);
  const audioTracks = () => player.getTracksFor?.("audio") ?? [];
  return {
    detach: () => {
      const kbps = player.getAverageThroughput?.("video") ?? 0;
      if (kbps > 0) rememberBandwidth(kbps * 1000);
      player.destroy();
    },
    audio: () => {
      const tracks = audioTracks();
      const current = player.getCurrentTrackFor?.("audio");
      const index = current ? tracks.indexOf(current) : -1;
      return {
        options: tracks.map((t, i) => ({ id: `a${i}`, label: t.labels?.[0]?.text || t.lang || "", lang: t.lang ?? null, forced: false })),
        current: index >= 0 ? `a${index}` : null,
      };
    },
    setAudio: (id) => {
      const track = audioTracks()[Number(id.slice(1))];
      if (track) player.setCurrentTrack?.(track);
    },
    subtitles: () => NO_TRACKS,
    setSubtitle: () => undefined,
    qualities: () => ({
      options: sortQualities(representations().map((r) => ({ id: r.id, height: r.height ?? null, bitrate: r.bandwidth ?? null }))),
      selected: picked ?? "auto",
      playing: player.getCurrentRepresentationForType?.("video")?.id ?? null,
    }),
    setQuality: (id) => {
      picked = id === "auto" ? null : id;
      setAuto(picked === null);
      if (picked) player.setRepresentationForTypeById?.("video", picked, true);
      changed();
    },
  };
}

export function attachFile(video: HTMLVideoElement, stream: OpenedStream, { startAt }: EngineOptions): Engine {
  const seek = () => {
    if (startAt > 0) video.currentTime = startAt;
  };
  video.addEventListener("loadedmetadata", seek, { once: true });
  video.src = stream.url;
  return {
    detach: () => {
      video.removeEventListener("loadedmetadata", seek);
      video.removeAttribute("src");
      video.load();
    },
    audio: () => NO_TRACKS,
    setAudio: () => undefined,
    subtitles: () => NO_TRACKS,
    setSubtitle: () => undefined,
    qualities: () => NO_QUALITIES,
    setQuality: () => undefined,
  };
}
