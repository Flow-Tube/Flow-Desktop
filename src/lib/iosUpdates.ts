import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { create } from "zustand";

import { isTauriEnv } from "./api/env";
import { getAppMetadata } from "./appMetadata";
import { getString } from "./i18n/index";
import { isNativeGlassEnabled } from "./nativeGlass";
import { openExternal } from "./openExternal";

export type IosDistribution =
  | "free"
  | "developer"
  | "enterprise"
  | "testflight"
  | "appstore"
  | "simulator"
  | "sideload";

export interface IosUpdateInfo {
  currentVersion: string;
  currentTag: string | null;
  currentCommit: string | null;
  latestVersion: string;
  latestTag: string;
  releaseUrl: string;
  publishedAt: string | null;
  releaseNotes: string | null;
  updateAvailable: boolean;
  distribution: IosDistribution;
  hasDeveloperAccount: boolean;
  otaInstallUrl: string | null;
}

export const FLOW_IOS_RELEASES_URL = "https://github.com/redshark-dev/Flow-iOS/releases/latest";
const FLOW_IOS_RELEASES_API = "https://api.github.com/repos/redshark-dev/Flow-iOS/releases/latest";
const UPDATE_NOTIFICATION_TAPPED_EVENT = "notifications://update";

/** Fallback release check when previewing the adaptive UI in a plain browser without the iOS backend. */
async function checkReleaseInBrowser(): Promise<IosUpdateInfo> {
  const meta = await getAppMetadata();
  const response = await fetch(FLOW_IOS_RELEASES_API, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  const data = (await response.json()) as {
    tag_name?: string;
    html_url?: string;
    published_at?: string | null;
    body?: string | null;
  };
  const tag = (data.tag_name ?? "").trim();
  const latestVersion = tag.replace(/^v/, "") || meta.version;
  return {
    currentVersion: meta.version,
    currentTag: null,
    currentCommit: null,
    latestVersion,
    latestTag: tag || `v${meta.version}`,
    releaseUrl: data.html_url || FLOW_IOS_RELEASES_URL,
    publishedAt: data.published_at ?? null,
    releaseNotes: data.body ?? null,
    updateAvailable: Boolean(tag) && latestVersion !== meta.version,
    distribution: "free",
    hasDeveloperAccount: false,
    otaInstallUrl: null,
  };
}

export async function checkIosUpdate(force = false): Promise<IosUpdateInfo> {
  if (await isTauriEnv()) {
    try {
      return await invoke<IosUpdateInfo>("ios_check_app_update", { force });
    } catch (error) {
      if (isNativeGlassEnabled()) throw error;
    }
  }
  return checkReleaseInBrowser();
}

export async function notifyIosUpdate(info: IosUpdateInfo): Promise<boolean> {
  if (!(await isTauriEnv())) return false;
  try {
    return await invoke<boolean>("ios_notify_app_update", {
      tag: info.latestTag,
      title: getString("ios_update_available_title"),
      body: getString("ios_update_available_body", info.latestVersion),
    });
  } catch {
    return false;
  }
}

export async function triggerIosUpdateAction(info: IosUpdateInfo): Promise<void> {
  if (info.hasDeveloperAccount && info.otaInstallUrl) {
    await openExternal(info.otaInstallUrl);
    return;
  }
  if (info.distribution === "testflight") {
    await openExternal("itms-beta://");
    return;
  }
  await openExternal(info.releaseUrl || FLOW_IOS_RELEASES_URL);
}

export async function onUpdateNotificationTapped(callback: (tag: string) => void): Promise<UnlistenFn> {
  if (!(await isTauriEnv())) return () => {};
  const take = async () => {
    try {
      const tag = await invoke<string | null>("ios_take_update_notification_tap");
      if (tag) callback(tag);
    } catch {
      // Ignore outside native iOS builds.
    }
  };
  const unlisten = await listen(UPDATE_NOTIFICATION_TAPPED_EVENT, () => void take());
  await take();
  return unlisten;
}

interface IosUpdateState {
  status: "idle" | "checking" | "ready" | "error";
  info: IosUpdateInfo | null;
  error: string | null;
  autoTriggeredTag: string | null;
  check: (options?: { force?: boolean; notify?: boolean; autoInstall?: boolean }) => Promise<IosUpdateInfo | null>;
}

export const useIosUpdateStore = create<IosUpdateState>((set, get) => ({
  status: "idle",
  info: null,
  error: null,
  autoTriggeredTag: null,

  check: async (options) => {
    if (get().status === "checking") return get().info;
    set({ status: "checking", error: null });
    try {
      const info = await checkIosUpdate(Boolean(options?.force));
      set({ status: "ready", info, error: null });
      if (info.updateAvailable) {
        if (options?.autoInstall && info.hasDeveloperAccount && info.otaInstallUrl && get().autoTriggeredTag !== info.latestTag) {
          set({ autoTriggeredTag: info.latestTag });
          await openExternal(info.otaInstallUrl);
        } else if (options?.notify && info.distribution !== "testflight" && info.distribution !== "appstore") {
          await notifyIosUpdate(info);
        }
      }
      return info;
    } catch (error) {
      set({ status: "error", error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  },
}));
