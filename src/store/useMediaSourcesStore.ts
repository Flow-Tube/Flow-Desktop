import { create } from "zustand";

import { normalizeBackendError, type BackendApiError } from "../lib/api/errors";
import {
  addRepo,
  getExtensions,
  getRepos,
  removeRepo,
  setExtensionOrder,
  setExtensionsEnabled,
  updateRepos,
  type ExtensionSummary,
  type RepoPreview,
  type RepoSummary,
  type SyncReport,
} from "../lib/api/mediaExt";
import { getString } from "../lib/i18n/index";
import { useUiStore } from "./useUiStore";

/** Movies & TV source lists and their extensions. They belong to the install, not a profile. */
interface MediaSourcesState {
  repos: RepoSummary[];
  extensions: ExtensionSummary[];
  loaded: boolean;
  checking: boolean;
  load: () => Promise<void>;
  add: (preview: RepoPreview) => Promise<SyncReport>;
  remove: (url: string) => Promise<void>;
  setEnabled: (ids: string[], enabled: boolean) => Promise<void>;
  setOrder: (ids: string[]) => Promise<void>;
  /** Due lists only unless `force`; a failed list keeps its error on its row. */
  update: (force: boolean) => Promise<BackendApiError | null>;
}

function failed() {
  useUiStore.getState().showToast({ variant: "error", message: getString("media_sources_save_failed") });
}

export const useMediaSourcesStore = create<MediaSourcesState>((set, get) => ({
  repos: [],
  extensions: [],
  loaded: false,
  checking: false,
  load: async () => {
    const [repos, extensions] = await Promise.all([getRepos(), getExtensions()]);
    set({ repos, extensions, loaded: true });
  },
  add: async (preview) => {
    try {
      return await addRepo(preview);
    } finally {
      await get().load().catch(() => undefined);
    }
  },
  remove: async (url) => {
    await removeRepo(url);
    await get().load();
  },
  setEnabled: async (ids, enabled) => {
    const before = get().extensions;
    const wanted = new Set(ids);
    set({ extensions: before.map((e) => (wanted.has(e.id) ? { ...e, enabled } : e)) });
    try {
      await setExtensionsEnabled(ids, enabled);
    } catch {
      set({ extensions: before });
      failed();
    }
  },
  setOrder: async (ids) => {
    const before = get().extensions;
    const rank = new Map(ids.map((id, index) => [id, index]));
    const reordered = [...before]
      .map((e) => ({ ...e, priority: rank.get(e.id) ?? ids.length + e.priority }))
      .sort((a, b) => a.priority - b.priority);
    set({ extensions: reordered });
    try {
      await setExtensionOrder(ids);
    } catch {
      set({ extensions: before });
      failed();
    }
  },
  update: async (force) => {
    if (get().checking) return null;
    set({ checking: true });
    try {
      await updateRepos(force);
      return null;
    } catch (error) {
      return normalizeBackendError(error);
    } finally {
      await get().load().catch(() => undefined);
      set({ checking: false });
    }
  },
}));
