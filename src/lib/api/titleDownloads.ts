import { invokeBackend } from "./errors";
import type { OpenedStream, StreamKind } from "./mediaExt";
import type { SearchOptions } from "../titles/useSearchOptions";

/** What the window knows about a title, kept with its download so it shows offline. */
export interface TitleDownloadInfo {
  /** The movie, or the episode's show. */
  title: string;
  episodeName?: string | null;
  year?: number | null;
  poster?: string | null;
  still?: string | null;
  details?: Record<string, unknown>;
}

export interface TitleDownloadRequest {
  mediaId: string;
  info: TitleDownloadInfo;
  /** How a new search asks for streams when the picked one is gone. */
  search: SearchOptions;
  maxHeight: number;
  /** A stream already found: the playing one or one picked from the list. */
  pick?: { resolveId: string; streamId: number } | null;
  /** Audio languages to prefer, best first; the viewer's usual choice when left out. */
  audioLangs?: string[] | null;
  /** Subtitle languages to save; the viewer's languages when left out, none when empty. */
  subtitleLangs?: string[] | null;
  externalSubtitles?: Array<{ id: string; lang: string }>;
  folder?: string | null;
}

export type TitleDownloadStatus = "queued" | "searching" | "downloading" | "finishing" | "paused" | "failed" | "completed" | "cancelled";

/** Why a download failed or paused. */
export type TitleDownloadError = "noStream" | "blocked" | "network" | "unsupported" | "space" | "disk";

export interface TitleDownloadProgress {
  id: string;
  mediaId: string;
  status: TitleDownloadStatus;
  title: string;
  episodeName: string | null;
  poster: string | null;
  bytes: number;
  totalBytes: number | null;
  fraction: number | null;
  bytesPerSec: number | null;
  error: TitleDownloadError | null;
}

export interface SavedSubtitleFile {
  lang: string;
  label: string;
  forced: boolean;
  path: string;
}

/** A finished download. */
export interface SavedTitle {
  mediaId: string;
  kind: "movie" | "episode";
  tmdbId: number;
  season: number | null;
  episode: number | null;
  title: string;
  episodeName: string | null;
  year: number | null;
  filePath: string;
  layout: "fragmented" | "file";
  container: string;
  sizeBytes: number;
  durationMs: number;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  audioLang: string | null;
  subtitlesJson: string;
  source: string;
  detailsJson: string;
  createdAt: number;
  posterUrl: string | null;
  stillUrl: string | null;
  /** False when the file was moved or deleted outside Flow. */
  available: boolean;
}

export interface DownloadTrack {
  lang: string | null;
  name: string;
  forced: boolean;
  /** An audio language only an extra track has: saved as a file beside the video. */
  separate: boolean;
}

/** What one found stream offers a download. */
export interface TitleDownloadOptions {
  kind: StreamKind;
  qualities: Array<{ height: number; bytes: number | null }>;
  audio: DownloadTrack[];
  subtitles: DownloadTrack[];
  sizeBytes: number | null;
  folder: string;
  freeBytes: number | null;
}

export interface OpenedDownload {
  stream: OpenedStream;
  skips: unknown;
  source: string;
}

export const TITLE_DOWNLOAD_EVENT = "titles://download";

export function startTitleDownload(request: TitleDownloadRequest): Promise<string> {
  return invokeBackend("titles_download_start", { request });
}

export function pauseTitleDownload(id: string): Promise<void> {
  return invokeBackend("titles_download_pause", { id });
}

export function resumeTitleDownload(id: string): Promise<void> {
  return invokeBackend("titles_download_resume", { id });
}

export function cancelTitleDownload(id: string): Promise<void> {
  return invokeBackend("titles_download_cancel", { id });
}

/** Downloads not finished yet; the first call also picks up jobs from the last run. */
export function titleDownloadProgress(): Promise<TitleDownloadProgress[]> {
  return invokeBackend("titles_download_progress");
}

export function listSavedTitles(): Promise<SavedTitle[]> {
  return invokeBackend("titles_downloads");
}

export function deleteSavedTitles(mediaIds: string[]): Promise<void> {
  return invokeBackend("titles_download_delete", { mediaIds });
}

export function revealSavedTitle(mediaId: string): Promise<void> {
  return invokeBackend("titles_download_reveal", { mediaId });
}

export function titleDownloadOptions(resolveId: string, streamId: number, folder: string | null): Promise<TitleDownloadOptions> {
  return invokeBackend("titles_download_options", { resolveId, streamId, folder });
}

/** Deletes saved titles watched more than a day ago; returns how many. */
export function cleanupWatchedTitles(): Promise<number> {
  return invokeBackend("titles_download_cleanup_watched");
}

/** Adds files in the download folder the list doesn't have, from another install or an earlier build; returns how many. */
export function findEarlierTitleDownloads(): Promise<number> {
  return invokeBackend("titles_download_find_earlier");
}

export function openSavedTitle(mediaId: string): Promise<OpenedDownload> {
  return invokeBackend("titles_download_open", { mediaId });
}
