import { invokeBackend } from "./errors";
import type { TitleKind, TitleSummary } from "./titles";

export type ImportSource = "letterboxd" | "imdb" | "trakt" | "simkl" | "mal";

export interface ImportProgress {
  done: number;
  total: number;
}

/** A row the matcher wasn't sure about, with up to three titles it might be. */
export interface UnsureRow {
  row: number;
  title: string;
  year: number | null;
  show: boolean;
  candidates: TitleSummary[];
}

/** A read and matched file, waiting to be written. */
export interface ImportPreview {
  session: number;
  source: ImportSource;
  fileName: string;
  rows: number;
  sure: number;
  movies: number;
  shows: number;
  watches: number;
  episodes: number;
  ratings: number;
  watchlist: number;
  lists: number;
  unsure: UnsureRow[];
  notes: string[];
}

export interface ImportRecord {
  id: number;
  source: ImportSource;
  fileName: string;
  titles: number;
  episodes: number;
  diary: number;
  lists: number;
  createdAt: number;
  undoneAt: number | null;
}

/** The viewer's title for an unsure row. */
export interface ImportPick {
  row: number;
  kind: TitleKind;
  tmdb: number;
}

export const TITLE_IMPORT_EXTENSIONS = ["zip", "csv", "json", "xml", "gz"];

/** Reads another app's export and finds its titles on TMDB; progress arrives as rows are matched. */
export async function readTitleImport(path: string, onProgress: (progress: ImportProgress) => void): Promise<ImportPreview> {
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<ImportProgress>();
  channel.onmessage = onProgress;
  return invokeBackend<ImportPreview>("titles_import_read", { path, onProgress: channel });
}

/** Writes the read file: every sure row plus the picked ones. */
export function applyTitleImport(session: number, picks: ImportPick[]): Promise<ImportRecord> {
  return invokeBackend<ImportRecord>("titles_import_apply", { session, picks });
}

export function cancelTitleImport(): Promise<void> {
  return invokeBackend<void>("titles_import_cancel");
}

export function getTitleImports(): Promise<ImportRecord[]> {
  return invokeBackend<ImportRecord[]>("titles_imports");
}

export function undoTitleImport(id: number): Promise<void> {
  return invokeBackend<void>("titles_import_undo", { id });
}

export type TitleExportFormat = "flow" | "letterboxd" | "csv";

/** Writes the profile's Movies & TV data to a picked file. */
export function exportTitles(format: TitleExportFormat, path: string): Promise<void> {
  return invokeBackend<void>("titles_export", { format, path });
}
