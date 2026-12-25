import { create } from "zustand";

import { getSetting, setSetting } from "../lib/api/db";
import type { Comment } from "../types/video";

/** What a saved comment was written under. */
export interface CommentTarget {
  kind: "video" | "short" | "post";
  id: string;
  title: string;
  channelName: string;
  channelId: string | null;
  durationSeconds: number | null;
}

export interface SavedComment {
  comment: Comment;
  target: CommentTarget;
  savedAt: number;
}

interface SavedCommentsState {
  /** Newest first. */
  items: SavedComment[];
  loaded: boolean;
  load: () => Promise<void>;
  /** True when the comment is saved now. */
  toggle: (comment: Comment, target: CommentTarget) => boolean;
  remove: (commentId: string) => void;
  /** Puts a removed one back in its place, for Undo. */
  restore: (saved: SavedComment) => void;
}

/** A setting, so that backups and profiles take the saved comments along. */
const STORE_KEY = "ios_saved_comments";

/** A comment as it is kept: how to load its replies is only good for a while. */
const keep = ({ continuationToken: _token, ...comment }: Comment): Comment => comment;

let loading: Promise<void> | null = null;

export const useSavedCommentsStore = create<SavedCommentsState>((set, get) => {
  const change = (items: SavedComment[]) => {
    const before = get().items;
    set({ items });
    void setSetting(STORE_KEY, JSON.stringify(items)).catch((error) => {
      console.warn("Failed to save the kept comments", error);
      set({ items: before });
    });
  };
  return {
    items: [],
    loaded: false,

    load: () => {
      if (get().loaded) return Promise.resolve();
      loading ??= getSetting(STORE_KEY)
        .then((raw) => set({ items: raw ? (JSON.parse(raw) as SavedComment[]) : [], loaded: true }))
        .catch((error) => console.warn("Failed to read the kept comments", error))
        .finally(() => {
          loading = null;
        });
      return loading;
    },

    toggle: (comment, target) => {
      // Written before they are read, the list would lose every comment kept earlier.
      if (!get().loaded) return false;
      if (get().items.some((item) => item.comment.id === comment.id)) {
        get().remove(comment.id);
        return false;
      }
      change([{ comment: keep(comment), target, savedAt: Date.now() }, ...get().items]);
      return true;
    },

    remove: (commentId) => change(get().items.filter((item) => item.comment.id !== commentId)),

    restore: (saved) => {
      if (get().items.some((item) => item.comment.id === saved.comment.id)) return;
      change([...get().items, saved].sort((a, b) => b.savedAt - a.savedAt));
    },
  };
});

/** The comments whose words, author, title or channel hold every word of the search. */
export function matchingComments(items: SavedComment[], query: string): SavedComment[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter(({ comment, target }) => {
    const text = `${comment.text} ${comment.author} ${target.title} ${target.channelName}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
