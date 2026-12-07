import { knownBandwidth } from "../titles/bandwidth";
import type { TitleDecoders } from "../titles/mediaLanguage";
import { invokeBackend } from "./errors";
import type { TitleSummary } from "./titles";

/** `mkv` streams are remuxed by the proxy and open as `hls`. */
export type StreamKind = "hls" | "dash" | "mp4" | "mkv";

export interface OpenedSubtitle {
  url: string;
  lang: string | null;
  label: string | null;
  default: boolean;
  forced: boolean;
}

/** A source's stream, registered on the proxy's `/mext/` route. */
export interface OpenedStream {
  token: string;
  url: string;
  kind: StreamKind;
  label: string;
  height: number | null;
  audioLangs: string[];
  subtitles: OpenedSubtitle[];
  /** Audio beyond what the stream carries, such as an English MP3 beside German video (G29). */
  audioTracks: Array<{ url: string; lang: string | null }>;
}

export function closeStream(token: string): Promise<void> {
  return invokeBackend("media_ext_close_stream", { token });
}

export type SourceOutcome =
  | { kind: "found"; streams: number; external: number }
  | { kind: "nothing" }
  | { kind: "timedOut" }
  | { kind: "failed"; why: string }
  | { kind: "otherLanguage" };

/** One stream search as the Diagnostics page shows it. */
export interface SearchReport {
  mediaId: string;
  title: string;
  startedAt: number;
  tookMs: number;
  done: boolean;
  sources: Array<{ source: string; outcome: SourceOutcome; afterMs: number }>;
}

export function recentSearches(): Promise<SearchReport[]> {
  return invokeBackend("media_ext_recent_searches");
}

/** How a warm-up's first segments arrived: within their own playing time, or not. */
export interface WarmPace {
  mediaSecs: number;
  tookSecs: number;
  keptUp: boolean;
}

/** Bytes an opened stream has received, and the sizes its hosts declared for them. */
export interface StreamProgress {
  received: number;
  expected: number;
}

/** How much of an opened stream has arrived; `null` for streams the relay doesn't count. */
export function streamProgress(token: string): Promise<StreamProgress | null> {
  return invokeBackend("media_ext_stream_progress", { token });
}

/** Fetches the start of an opened stream ahead of the player, from `startSec`; resolves once it is in or has taken longer than it plays. */
export function warmStream(token: string, startSec: number, maxHeight: number, bandwidthBps: number | null): Promise<WarmPace | null> {
  return invokeBackend("media_ext_warm", { token, startSec, maxHeight, bandwidthBps });
}

/** What a source list shows before it is trusted. */
export interface RepoPreview {
  url: string;
  name: string;
  keyId: string;
  pubkey: string;
  fingerprint: string[];
  providers: number;
  extractors: number;
}

export interface RepoSummary {
  url: string;
  name: string;
  keyId: string;
  fingerprint: string[];
  addedAt: number;
  lastChecked: number | null;
  lastError: string | null;
  lastErrorKind: string | null;
}

export type ExtensionKind = "provider" | "extractor";
export type ExtensionHealth = "ok" | "empty" | "blocked" | "error";

export interface ExtensionSummary {
  id: string;
  name: string;
  kind: ExtensionKind;
  version: string;
  languages: string[];
  repoUrl: string;
  enabled: boolean;
  priority: number;
  status: ExtensionHealth | null;
  browser: boolean;
  eval: boolean;
}

export interface SyncReport {
  installed: number;
  skipped: Array<{ id: string; reason: string }>;
}

export function previewRepo(url: string): Promise<RepoPreview> {
  return invokeBackend("media_ext_repo_preview", { url });
}

export function addRepo(preview: RepoPreview): Promise<SyncReport> {
  return invokeBackend("media_ext_repo_add", { url: preview.url, keyId: preview.keyId, pubkey: preview.pubkey });
}

export function removeRepo(url: string): Promise<void> {
  return invokeBackend("media_ext_repo_remove", { url });
}

export function getRepos(): Promise<RepoSummary[]> {
  return invokeBackend("media_ext_repos");
}

export function getExtensions(): Promise<ExtensionSummary[]> {
  return invokeBackend("media_ext_extensions");
}

export function setExtensionsEnabled(ids: string[], enabled: boolean): Promise<void> {
  return invokeBackend("media_ext_set_enabled", { ids, enabled });
}

export function setExtensionOrder(ids: string[]): Promise<void> {
  return invokeBackend("media_ext_set_order", { ids });
}

/** Checks the lists that are due (every 12 hours), or every list when `force` is set. */
export function updateRepos(force: boolean): Promise<Record<string, SyncReport>> {
  return invokeBackend("media_ext_update", { force });
}

/** A title in a source's own browse row, matched to TMDB (G27). */
export interface SectionItem extends TitleSummary {
  episode: number | null;
  audioLangs: string[];
  subLangs: string[];
}

export interface SourceSection {
  providerId: string;
  providerName: string;
  id: string;
  /** In the site's own language. */
  title: string;
  items: SectionItem[];
}

export interface SectionsUpdate {
  sections: SourceSection[];
  done: boolean;
}

/** The enabled sources' browse rows; updates arrive as each source answers. */
export async function getSourceSections(onUpdate: (update: SectionsUpdate) => void): Promise<void> {
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<SectionsUpdate>();
  channel.onmessage = onUpdate;
  return invokeBackend("media_ext_sections", { onUpdate: channel });
}

/** A stream found for a title, ranked best first. */
export interface RankedStream {
  id: number;
  label: string;
  kind: StreamKind;
  height: number | null;
  sizeBytes: number | null;
  audioLangs: string[];
  subtitleLangs: string[];
  /** Subtitles burned into the picture. */
  burnedSubLangs: string[];
  /** The provider's name. */
  source: string;
  /** The video host's name, when a host extension produced the stream. */
  host: string | null;
  /** More than this device's connection carries, by the search's estimate. */
  tooHeavy: boolean;
}

export interface ResolveUpdate {
  resolveId: string;
  streams: RankedStream[];
  done: boolean;
  failures: Array<{ source: string; kind: string }>;
  /** Set when the search finished with nothing: `noSourcesFound` or `extensionBlocked`. */
  errorKind: string | null;
  /** The audio language the player should pick when a stream has several. */
  preferredAudio: string | null;
  /** The viewer's language, for subtitles when the audio is in another. */
  preferredSubtitles: string | null;
  /** Torrents and files the built-in player can't open, best first. */
  external: ExternalStream[];
}

/** A result for an external player: a torrent's magnet link, or a file's address. */
export interface ExternalStream {
  kind: "torrent" | "file";
  /** The release's name. */
  title: string;
  /** What the add-on calls it ("Torrentio 4k HDR"). */
  tag: string;
  link: string;
  height: number | null;
  sizeBytes: number | null;
  seeders: number | null;
  source: string;
}

/** A Stremio add-on added as a source. Its link stays in the backend: it can hold the user's keys. */
export interface StremioAddon {
  id: string;
  name: string;
  version: string;
  description: string;
  logo: string | null;
  host: string;
}

export interface AddedStremioAddon extends StremioAddon {
  enabled: boolean;
}

/** A video player installed on this computer that file results can be opened in. */
export interface ExternalPlayer {
  id: string;
  name: string;
}

export function getExternalPlayers(): Promise<ExternalPlayer[]> {
  return invokeBackend("media_ext_external_players");
}

/** Opens a listed result in another app: a torrent in the torrent app, a file in `player`. */
export function openExternal(resolveId: string, link: string, player: string | null): Promise<void> {
  return invokeBackend("media_ext_open_external", { resolveId, link, player });
}

export function previewStremioAddon(url: string): Promise<StremioAddon> {
  return invokeBackend("media_ext_stremio_preview", { url });
}

export function addStremioAddon(url: string): Promise<StremioAddon> {
  return invokeBackend("media_ext_stremio_add", { url });
}

export function getStremioAddons(): Promise<AddedStremioAddon[]> {
  return invokeBackend("media_ext_stremio_addons");
}

export function removeStremioAddon(id: string): Promise<void> {
  return invokeBackend("media_ext_stremio_remove", { id });
}

export function setStremioAddonEnabled(id: string, enabled: boolean): Promise<void> {
  return invokeBackend("media_ext_stremio_set_enabled", { id, enabled });
}

/** Original-language audio (with subtitles) or audio in the viewer's language. */
export type AudioPreference = "original" | "dubbed";

/** Asks every enabled source for a movie or episode; updates arrive as each one answers. */
export async function resolveStreams(
  id: string,
  options: { maxHeight: number; audio: AudioPreference; maxSizeGb: number; myLanguagesOnly: boolean } & TitleDecoders,
  onUpdate: (update: ResolveUpdate) => void,
): Promise<string> {
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<ResolveUpdate>();
  channel.onmessage = onUpdate;
  // The speed playback last measured, so streams too heavy for it rank lower.
  const connectionBps = knownBandwidth();
  return invokeBackend("media_ext_resolve", { id, options: { ...options, connectionBps }, onUpdate: channel });
}

export function cancelResolve(resolveId: string): Promise<void> {
  return invokeBackend("media_ext_resolve_cancel", { resolveId });
}

export function openResolvedStream(resolveId: string, streamId: number): Promise<OpenedStream> {
  return invokeBackend("media_ext_open", { resolveId, streamId });
}

/** A stream that wouldn't play counts against the extension that returned it. */
export function reportStreamFailed(resolveId: string, streamId: number, reason: string): Promise<void> {
  return invokeBackend("media_ext_report_failed", { resolveId, streamId, reason });
}

/** A subtitle file OpenSubtitles has for a title, opened with `openExternalSubtitle`. */
export interface SubtitleChoice {
  id: string;
  /** A primary language subtag, or empty when unknown. */
  lang: string;
}

export function listExternalSubtitles(mediaId: string): Promise<SubtitleChoice[]> {
  return invokeBackend<SubtitleChoice[]>("media_ext_subtitles", { id: mediaId });
}

export function openExternalSubtitle(id: string): Promise<OpenedSubtitle> {
  return invokeBackend<OpenedSubtitle>("media_ext_open_subtitle", { id });
}

/** A subtitle file on this computer, served to the player as WebVTT. */
export function openLocalSubtitle(path: string): Promise<OpenedSubtitle> {
  return invokeBackend<OpenedSubtitle>("media_ext_open_local_subtitle", { path });
}
