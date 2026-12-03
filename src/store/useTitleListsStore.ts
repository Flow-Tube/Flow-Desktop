import { create } from "zustand";

import {
  addToTitleList,
  createTitleList,
  deleteTitleList,
  getTitleLists,
  orderTitleLists,
  removeFromTitleList,
  renameTitleList,
  setTitleListRules,
  type ListItem,
  type ListRules,
  type TitleList,
} from "../lib/api/titleLists";
import { getPlural, getString } from "../lib/i18n/index";
import { useUiStore } from "./useUiStore";

interface TitleListsState {
  lists: TitleList[];
  loaded: boolean;
  /** The titles the add-to-list dialog is open for, or null. */
  adding: ListItem[] | null;
  openAdd: (items: ListItem[]) => void;
  closeAdd: () => void;
  load: () => Promise<void>;
  /** Makes a list, holding `items` when given; resolves to it, or null when the save fails. */
  create: (name: string, items?: ListItem[]) => Promise<TitleList | null>;
  /** Makes a dynamic list with these rules; resolves to it, or null when the save fails. */
  createDynamic: (name: string, rules: ListRules) => Promise<TitleList | null>;
  /** Saves a dynamic list's new rules; resolves to false when the save fails. */
  setRules: (id: number, rules: ListRules) => Promise<boolean>;
  rename: (id: number, name: string) => Promise<void>;
  remove: (id: number) => Promise<void>;
  /** Puts the lists in this order at once; goes back if the save fails. */
  order: (ids: number[]) => Promise<void>;
  /** Adds titles with a toast that names the list; resolves to false when the save fails. */
  addItems: (id: number, items: ListItem[]) => Promise<boolean>;
  removeItems: (id: number, ids: string[]) => Promise<boolean>;
}

function failed(error: unknown, what: string) {
  console.error(what, error);
  useUiStore.getState().showToast({ variant: "error", message: getString("titles_save_failed") });
}

export const useTitleListsStore = create<TitleListsState>((set, get) => ({
  lists: [],
  loaded: false,
  adding: null,
  openAdd: (items) => set({ adding: items }),
  closeAdd: () => set({ adding: null }),
  load: async () => {
    try {
      set({ lists: await getTitleLists(), loaded: true });
    } catch (error) {
      console.error("Couldn't read the Movies & TV lists", error);
      set({ loaded: true });
    }
  },
  create: async (name, items = []) => {
    try {
      const list = await createTitleList(name, items);
      set({ lists: [...get().lists, list] });
      return list;
    } catch (error) {
      failed(error, "Couldn't make a Movies & TV list");
      return null;
    }
  },
  createDynamic: async (name, rules) => {
    try {
      const list = await createTitleList(name, [], rules);
      set({ lists: [...get().lists, list] });
      return list;
    } catch (error) {
      failed(error, "Couldn't make a dynamic Movies & TV list");
      return null;
    }
  },
  setRules: async (id, rules) => {
    const before = get().lists;
    set({ lists: before.map((list) => (list.id === id ? { ...list, rules } : list)) });
    try {
      await setTitleListRules(id, rules);
      return true;
    } catch (error) {
      set({ lists: before });
      failed(error, "Couldn't save a dynamic list's rules");
      return false;
    }
  },
  rename: async (id, name) => {
    const before = get().lists;
    set({ lists: before.map((list) => (list.id === id ? { ...list, name: name.trim() } : list)) });
    try {
      await renameTitleList(id, name);
    } catch (error) {
      set({ lists: before });
      failed(error, "Couldn't rename a Movies & TV list");
    }
  },
  remove: async (id) => {
    const before = get().lists;
    set({ lists: before.filter((list) => list.id !== id) });
    try {
      await deleteTitleList(id);
    } catch (error) {
      set({ lists: before });
      failed(error, "Couldn't delete a Movies & TV list");
    }
  },
  order: async (ids) => {
    const before = get().lists;
    const byId = new Map(before.map((list) => [list.id, list]));
    set({ lists: ids.flatMap((id) => byId.get(id) ?? []) });
    try {
      await orderTitleLists(ids);
    } catch (error) {
      set({ lists: before });
      failed(error, "Couldn't reorder the Movies & TV lists");
    }
  },
  addItems: async (id, items) => {
    try {
      const added = await addToTitleList(id, items);
      const name = get().lists.find((list) => list.id === id)?.name ?? "";
      useUiStore.getState().showToast({
        variant: "info",
        message: added === 0 ? getString("titles_list_already_in", name) : getPlural("titles_list_added", added, name),
      });
      void get().load();
      return true;
    } catch (error) {
      failed(error, "Couldn't add to a Movies & TV list");
      return false;
    }
  },
  removeItems: async (id, ids) => {
    try {
      await removeFromTitleList(id, ids);
      void get().load();
      return true;
    } catch (error) {
      failed(error, "Couldn't take titles out of a Movies & TV list");
      return false;
    }
  },
}));
