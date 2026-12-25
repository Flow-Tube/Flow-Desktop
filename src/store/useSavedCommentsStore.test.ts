import { beforeEach, describe, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => ({ value: null as string | null, fail: false }));
vi.mock("../lib/api/db", () => ({
  getSetting: vi.fn(() => Promise.resolve(stored.value)),
  setSetting: vi.fn((_key: string, value: string) => {
    if (stored.fail) return Promise.reject(new Error("disk full"));
    stored.value = value;
    return Promise.resolve();
  }),
}));

import { matchingComments, useSavedCommentsStore, type CommentTarget } from "./useSavedCommentsStore";
import type { Comment } from "../types/video";

const target: CommentTarget = { kind: "video", id: "v", title: "Starship", channelName: "NSF", channelId: null, durationSeconds: 60 };
const comment = (id: string, text = id): Comment => ({ id, author: "Ada", text, continuationToken: "short-lived" });
const ids = () => useSavedCommentsStore.getState().items.map((item) => item.comment.id);

describe("comments kept on the device", () => {
  beforeEach(() => {
    stored.value = null;
    stored.fail = false;
    useSavedCommentsStore.setState({ items: [], loaded: true });
  });

  it("keeps a comment and lets it go on the second tap", () => {
    const { toggle } = useSavedCommentsStore.getState();
    expect(toggle(comment("a"), target)).toBe(true);
    expect(toggle(comment("b"), target)).toBe(true);
    expect(ids()).toEqual(["b", "a"]);
    expect(stored.value).not.toContain("short-lived");
    expect(toggle(comment("b"), target)).toBe(false);
    expect(ids()).toEqual(["a"]);
  });

  it("never writes over a list that has not been read", () => {
    stored.value = "earlier";
    useSavedCommentsStore.setState({ loaded: false });
    expect(useSavedCommentsStore.getState().toggle(comment("a"), target)).toBe(false);
    expect(stored.value).toBe("earlier");
  });

  it("goes back to what was stored when saving fails", async () => {
    stored.fail = true;
    useSavedCommentsStore.getState().toggle(comment("a"), target);
    await vi.waitFor(() => expect(ids()).toEqual([]));
  });

  it("finds a comment by every word, wherever each stands", () => {
    const item = { comment: comment("a", "What a landing"), target, savedAt: 1 };
    expect(matchingComments([item], "landing starship ada")).toEqual([item]);
    expect(matchingComments([item], "landing falcon")).toEqual([]);
  });
});
