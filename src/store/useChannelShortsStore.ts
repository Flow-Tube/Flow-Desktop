import { create } from "zustand";
import { getSetting, setSetting } from "../lib/api/db";
import { useUiStore } from "./useUiStore";
import { getString } from "../lib/i18n/index";

const EXCLUDED_KEY = "subscription_shorts_excluded_channels";
const ALLOWED_KEY = "shorts_allowed_channels";

export interface AllowedShortChannel {
  id: string;
  name: string;
  avatarUrl?: string;
}

const cleanId = (channelId: string) => channelId.replace("channel:", "").trim();

function parseAllowed(raw: string | null): { ids: Set<string>; entries: AllowedShortChannel[] } {
  if (!raw) return { ids: new Set(), entries: [] };
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return { ids: new Set(), entries: [] };
  const seen = new Set<string>();
  const entries: AllowedShortChannel[] = [];
  for (const item of parsed) {
    if (typeof item === "string") {
      const id = cleanId(item);
      if (id && !seen.has(id)) {
        seen.add(id);
        entries.push({ id, name: id });
      }
    } else if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string") {
      const record = item as { id: string; name?: unknown; avatarUrl?: unknown };
      const id = cleanId(record.id);
      if (id && !seen.has(id)) {
        seen.add(id);
        entries.push({
          id,
          name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : id,
          avatarUrl: typeof record.avatarUrl === "string" && record.avatarUrl ? record.avatarUrl : undefined,
        });
      }
    }
  }
  return { ids: seen, entries };
}

interface ChannelShortsState {
  /** Channels whose Shorts stay out of the subscription feed. */
  excluded: Set<string>;
  /** Channels explicitly allowed to show Shorts even when Shorts are globally banned. */
  allowed: Set<string>;
  allowedEntries: AllowedShortChannel[];
  loaded: boolean;
  load: () => Promise<void>;
  /** Flips one channel in `excluded`; goes back if the write fails. */
  toggle: (channelId: string) => Promise<void>;
  /** Adds or removes one channel from `allowed`; rolls back if the write fails. */
  toggleAllowed: (channelId: string, meta?: { name?: string; avatarUrl?: string }) => Promise<void>;
}

export const useChannelShortsStore = create<ChannelShortsState>((set, get) => ({
  excluded: new Set(),
  allowed: new Set(),
  allowedEntries: [],
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    try {
      const [rawExcluded, rawAllowed] = await Promise.all([
        getSetting(EXCLUDED_KEY),
        getSetting(ALLOWED_KEY),
      ]);
      const parsedExcluded: unknown = rawExcluded ? JSON.parse(rawExcluded) : [];
      const { ids, entries } = parseAllowed(rawAllowed);
      set({
        excluded: new Set(Array.isArray(parsedExcluded) ? (parsedExcluded as string[]) : []),
        allowed: ids,
        allowedEntries: entries,
        loaded: true,
      });
    } catch (error) {
      console.warn("Failed to read channel Shorts preferences", error);
      set({ loaded: true });
    }
  },
  toggle: async (channelId) => {
    const previous = get().excluded;
    const next = new Set(previous);
    if (next.has(channelId)) next.delete(channelId);
    else next.add(channelId);
    set({ excluded: next });
    try {
      await setSetting(EXCLUDED_KEY, JSON.stringify([...next]));
    } catch (error) {
      console.error("Failed to save hidden channel Shorts", error);
      set({ excluded: previous });
      useUiStore.getState().showToast({ variant: "error", message: getString("feed_action_failed") });
    }
  },
  toggleAllowed: async (channelId, meta) => {
    const id = cleanId(channelId);
    if (!id) return;
    const prevIds = get().allowed;
    const prevEntries = get().allowedEntries;
    const nextIds = new Set(prevIds);
    let nextEntries: AllowedShortChannel[];
    if (nextIds.has(id)) {
      nextIds.delete(id);
      nextEntries = prevEntries.filter((entry) => entry.id !== id);
    } else {
      nextIds.add(id);
      const name = meta?.name?.trim() || id;
      nextEntries = [...prevEntries.filter((entry) => entry.id !== id), { id, name, avatarUrl: meta?.avatarUrl }];
    }
    set({ allowed: nextIds, allowedEntries: nextEntries });
    try {
      await setSetting(ALLOWED_KEY, JSON.stringify(nextEntries));
    } catch (error) {
      console.error("Failed to save allowed Shorts channels", error);
      set({ allowed: prevIds, allowedEntries: prevEntries });
      useUiStore.getState().showToast({ variant: "error", message: getString("feed_action_failed") });
    }
  },
}));
