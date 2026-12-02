import { invokeBackend } from "./errors";
import type { TitleKind } from "./titles";

/** One of the viewer's own Movies & TV lists. */
export interface TitleList {
  id: number;
  name: string;
  count: number;
  /** The first few posters, in the list's order. */
  covers: string[];
  createdAt: number;
  updatedAt: number;
}

/** A movie or show in a list, with a copy of its title and poster. */
export interface ListItem {
  /** `title:m<tmdb>` or `title:t<tmdb>`. */
  id: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  addedAt: number;
}

export const getTitleLists = () => invokeBackend<TitleList[]>("titles_lists");
export const getListItems = (list: number) => invokeBackend<ListItem[]>("titles_list_items", { list });
export const createTitleList = (name: string, items: ListItem[] = []) => invokeBackend<TitleList>("titles_list_create", { name, items });
export const renameTitleList = (list: number, name: string) => invokeBackend<void>("titles_list_rename", { list, name });
export const deleteTitleList = (list: number) => invokeBackend<void>("titles_list_delete", { list });
export const orderTitleLists = (ids: number[]) => invokeBackend<void>("titles_lists_order", { ids });
/** Resolves to how many of the titles weren't in the list yet. */
export const addToTitleList = (list: number, items: ListItem[]) => invokeBackend<number>("titles_list_add", { list, items });
export const removeFromTitleList = (list: number, ids: string[]) => invokeBackend<void>("titles_list_remove", { list, ids });
export const orderTitleList = (list: number, ids: string[]) => invokeBackend<void>("titles_list_order", { list, ids });
/** The ids of the lists a movie or show is in. */
export const getListMemberships = (id: string) => invokeBackend<number[]>("titles_list_memberships", { id });
