import type { ImportFailure, ImportOutcome } from "./backup";
import { invokeBackend } from "./errors";
import type { ImportProgress } from "./titleImports";

export interface BrowserProfile {
  browser: string;
  /** Empty for a browser without profiles. */
  name: string;
  path: string;
  lastUsed: number;
}

export interface BrowserProfiles {
  /** The one used last first. */
  profiles: BrowserProfile[];
  /** A Flatpak can't see the browsers' folders. */
  sandboxed: boolean;
}

export interface BrowserHistoryPreview {
  session: number;
  visits: number;
  videos: number;
  newVideos: number;
  shorts: number;
  songs: number;
  oldest: number;
  newest: number;
  /** Videos the import asks YouTube about. */
  lookUps: number;
}

export type BrowserHistoryRead = { type: "read"; preview: BrowserHistoryPreview } | { type: "failed"; reason: ImportFailure };

export function getBrowserProfiles(): Promise<BrowserProfiles> {
  return invokeBackend<BrowserProfiles>("browser_profiles");
}

/** Reads a profile folder or a history file. Nothing is saved. */
export function readBrowserHistory(path: string): Promise<BrowserHistoryRead> {
  return invokeBackend<BrowserHistoryRead>("read_browser_history", { path });
}

/** Saves what was read in `session`; progress arrives while titles and channels are looked up. */
export async function importBrowserHistory(session: number, onProgress: (progress: ImportProgress) => void): Promise<ImportOutcome> {
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<ImportProgress>();
  channel.onmessage = onProgress;
  return invokeBackend<ImportOutcome>("import_browser_history", { session, onProgress: channel });
}

export function stopBrowserHistoryLookup(): Promise<void> {
  return invokeBackend<void>("stop_browser_history_lookup");
}
